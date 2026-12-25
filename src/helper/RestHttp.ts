import * as http from "http";
import * as https from "https";
import { urlToHttpOptions } from "url";
import * as zlib from "zlib";
import { HttpProxyAgent } from "http-proxy-agent";
import { HttpsProxyAgent } from "https-proxy-agent";

// The HTTP request of dbFlux's own calls to rest_compile, the counterpart of rest_curl in dist/shell/_rest_lib.sh.
// Not node-fetch: VS Code patches http.request and https.request to use its own proxy settings instead of the
// agent of an extension (http.proxySupport "override", the default), so REST_PROXY would be ignored, except for localhost.

export interface IRestRequest {
  method:    "GET" | "POST";
  headers:   Record<string, string>;
  body?:     string;
  proxy?:    string;    // REST_PROXY, like curl's --proxy: without a scheme it is http://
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

export function parseProxyUrl(proxy: string): URL {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(proxy) ? proxy : `http://${proxy}`);
  } catch {
    throw new Error("REST_PROXY is not a valid URL");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`REST_PROXY uses ${url.protocol}//, dbFlux supports http:// and https:// proxies`);
  }
  return url;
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
    const req = request.proxy ? proxiedRequest(options, parseProxyUrl(request.proxy), onResponse)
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

// http.ClientRequest is what http.request and https.request create, VS Code does not patch it
function proxiedRequest(options: http.RequestOptions, proxy: URL, onResponse: (res: http.IncomingMessage) => void): http.ClientRequest {
  const secure = options.protocol === "https:";
  const agent = secure ? new HttpsProxyAgent(proxy) : new HttpProxyAgent(proxy);
  agent.protocol = secure ? "https:" : "http:";
  agent.defaultPort = secure ? 443 : 80;
  return new http.ClientRequest({ ...options, agent }, onResponse);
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
