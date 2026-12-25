import * as dns from "dns";
import * as http from "http";
import * as https from "https";
import { BlockList, isIP, LookupFunction } from "net";
import * as tls from "tls";
import { urlToHttpOptions } from "url";
import * as zlib from "zlib";
import { HttpProxyAgent } from "http-proxy-agent";
import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";

// The HTTP request of dbFlux's own calls to rest_compile, the counterpart of rest_curl in dist/shell/_rest_lib.sh.
// Not node-fetch: VS Code patches http.request and https.request to use its own proxy settings instead of the
// agent of an extension (http.proxySupport "override", the default), so REST_PROXY would be ignored, except for localhost.

export interface IRestRequest {
  method:    "GET" | "POST";
  headers:   Record<string, string>;
  body?:     string;
  proxy?:    string;    // REST_PROXY, as curl's --proxy reads it; not used for a host in NO_PROXY
  timeoutMs: number;
  label:     string;    // names the request in a timeout
}

export interface IRestResponse {
  status: number;
  body:   string;
}

// dbFlow's browser headers (dbFlow#80): Akamai in front of oracleapex.com blocks a request without them
const browserHeaders: Record<string, string> = {
  "user-agent":      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
  "accept":          "*/*",
  "accept-encoding": "gzip, deflate, br",
  "accept-language": "en-US,en;q=0.9",
  "sec-fetch-dest":  "document",
  "sec-fetch-mode":  "navigate",
  "sec-fetch-site":  "none",
  "sec-fetch-user":  "?1",
};

const PROXY_SCHEMES = ["http:", "https:", "socks4:", "socks4a:", "socks5:", "socks5h:"];

// REST_PROXY as curl reads --proxy: without a scheme it is http://, socks:// is socks4://, and without a port it is
// 1080, for http:// too; only https:// has its own, 443
export function parseProxyUrl(proxy: string): URL {
  const [, scheme, rest] = /^(?:([a-z][a-z0-9+.-]*):\/\/)?([^]*)$/i.exec(proxy)!;
  const protocol = (scheme ?? "http").toLowerCase().replace(/^socks$/, "socks4");
  let url: URL;
  try {
    url = new URL(`${protocol}://${rest}`);
  } catch {
    throw new Error("REST_PROXY is not a valid URL");
  }
  if (!PROXY_SCHEMES.includes(url.protocol)) {
    throw new Error(`REST_PROXY uses ${url.protocol}//, dbFlux supports http://, https://, socks4://, socks4a://, socks5:// and socks5h:// proxies`);
  }
  // read from the text: a URL object has no port for http://proxy:80 either
  const hasPort = /:\d+$/.test(rest.replace(/[/?#][^]*$/, "").replace(/^[^]*@/, ""));
  if (!hasPort && url.protocol !== "https:") {
    url.port = "1080";
  }
  return url;
}

// Whether curl would skip its proxy for a host (as in a URL, an IPv6 address in brackets) with this no_proxy list:
// names match themselves and their subdomains, addresses themselves or a CIDR block. A * counts only on its own.
export function noProxyMatches(host: string, list: string): boolean {
  if (list === "*") {
    return true;
  }
  const entries = list.split(/[\s,]+/).filter(entry => entry !== "");
  const address = host.replace(/^\[|\]$/g, "");
  const family = isIP(address);
  if (family === 0) {
    const name = host.toLowerCase().replace(/\.$/, "");
    return entries.map(entry => entry.toLowerCase().replace(/\.$/, "").replace(/^\./, ""))
      .some(entry => entry !== "" && (name === entry || name.endsWith(`.${entry}`)));
  }
  const type = family === 4 ? "ipv4" : "ipv6";
  return entries.some(entry => {
    const [, network, bits] = /^([^/]*)(?:\/(\d+))?$/.exec(entry) ?? [];
    const maxBits = family === 4 ? 32 : 128;
    const prefix = Number(bits ?? maxBits);
    if (network === undefined || isIP(network) !== family || prefix > maxBits) {
      return false;
    }
    const block = new BlockList();
    block.addSubnet(network, prefix, type);
    return block.check(address, type);
  });
}

// curl reads NO_PROXY for --proxy too, and the lower case name first
function skipsProxy(target: URL): boolean {
  return noProxyMatches(target.hostname, process.env.no_proxy || process.env.NO_PROXY || "");
}

// Without REST_PROXY the request follows VS Code's proxy settings. Redirects are not followed (nor does curl):
// they would carry the client token to another host.
export function restRequest(url: string, request: IRestRequest): Promise<IRestResponse> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (!["http:", "https:"].includes(target.protocol)) {
      throw new Error(`${target.protocol} is no http:// or https:// URL`);
    }
    const options: http.RequestOptions = {
      ...urlToHttpOptions(target), method: request.method, headers: { ...browserHeaders, ...request.headers },
    };
    const onResponse = (res: http.IncomingMessage) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", fail);
      res.on("end", () => {
        clearTimeout(timer);
        try {
          resolve({ status: res.statusCode ?? 0, body: decode(Buffer.concat(chunks), res.headers["content-encoding"]) });
        } catch (e) {
          reject(e);
        }
      });
    };
    const fail = (e: Error) => {
      clearTimeout(timer);
      reject(e);
    };
    const req = request.proxy ? unpatchedRequest(options, skipsProxy(target) ? undefined : parseProxyUrl(request.proxy), onResponse)
      : (target.protocol === "https:" ? https : http).request(options, onResponse);
    // covers the whole request, the body included
    const timer = setTimeout(() => {
      const timeout = new Error(`${request.label} timed out after ${request.timeoutMs / 1000}s`);
      reject(timeout);
      req.destroy(timeout);
    }, request.timeoutMs);
    req.on("error", fail);
    req.end(request.body);
  });
}

// Goes through the proxy, or without one straight to the server, whatever proxy VS Code is set to.
// http.ClientRequest is what http.request and https.request create, VS Code does not patch it.
function unpatchedRequest(options: http.RequestOptions, proxy: URL | undefined, onResponse: (res: http.IncomingMessage) => void): http.ClientRequest {
  const secure = options.protocol === "https:";
  const ca = secure || proxy?.protocol === "https:" ? trustedCertificates() : undefined;
  const agent = proxy ? proxyAgent(proxy, secure, ca) : secure ? new https.Agent() : new http.Agent();
  // with socks4:// the name is resolved here, and SOCKS4 has only IPv4 addresses
  const lookup: LookupFunction | undefined = proxy?.protocol === "socks4:"
    ? (host, lookupOptions, callback) => dns.lookup(host, { ...lookupOptions, family: 4 }, callback) : undefined;
  return new http.ClientRequest({ ...options, agent, ...(ca && { ca }), ...(lookup && { lookup }) }, onResponse);
}

function proxyAgent(proxy: URL, secure: boolean, ca: string[] | undefined): http.Agent {
  let agent: HttpProxyAgent<string> | HttpsProxyAgent<string> | SocksProxyAgent;
  if (proxy.protocol.startsWith("socks")) {
    agent = new SocksProxyAgent(proxy);
    // the agent leaves the brackets of an IPv6 address, which is then no address
    agent.proxy.host = proxy.hostname.replace(/^\[|\]$/g, "");
  } else {
    // this ca is for the connection to a https:// proxy, the one of the request is for the server
    const options = ca && { ca };
    agent = secure ? new HttpsProxyAgent(proxy, options) : new HttpProxyAgent(proxy, options);
  }
  agent.protocol = secure ? "https:" : "http:";
  agent.defaultPort = secure ? 443 : 80;
  return agent;
}

// The CAs of Node.js (bundled and NODE_EXTRA_CA_CERTS) and, like curl, the ones of the system: a company proxy that
// inspects TLS signs with a CA that is only there. VS Code adds them to https.request, which is not used here.
// Undefined (a Node.js before 22.15 can't read them): the defaults of Node.js.
function trustedCertificates(): string[] | undefined {
  if (typeof tls.getCACertificates !== "function") {
    return undefined;
  }
  return [...new Set([...tls.getCACertificates("default"), ...tls.getCACertificates("system")])];
}

function decode(body: Buffer, encoding: string | undefined): string {
  if (body.length === 0) {
    return "";
  }
  switch (encoding?.trim().toLowerCase()) {
    case "gzip":
    case "x-gzip":  return zlib.gunzipSync(body).toString("utf8");
    case "deflate": return zlib.inflateSync(body).toString("utf8");
    case "br":      return zlib.brotliDecompressSync(body).toString("utf8");
    default:        return body.toString("utf8");
  }
}
