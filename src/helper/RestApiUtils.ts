import { createHash } from "crypto";
import { commands, ExtensionContext, window } from "vscode";
import { getProjectInfos, IProjectInfos } from "../provider/AbstractBashTaskProvider";
import { ConfigurationManager } from "./ConfigurationManager";
import { CompileTaskStore, setAppPassword } from "../stores/CompileTaskStore";
import { LoggingService } from "./LoggingService";
import { MIN_REST_API_LEVEL } from "./RestApiLevel";
import { parseProxyUrl, restRequest } from "./RestHttp";
import { isTokenOnly } from "./RestSettings";
import { rtrim } from "./utilities";

// dbFlux's own requests to rest_compile and the check before every REST command, after the "Client contract"
// of dbFlow's scripts/setup/rest_compile/readme.md.

export interface IRestServerInfo {
  apiLevel: number;
  version: string | undefined;
}

// Why rest_compile can't be used. Neither the message nor the detail holds a secret.
export class RestServerError extends Error {
  constructor(
    message: string,
    readonly detail?: string,                      // the whole answer of the server, for the log
    readonly offersInstallGuide: boolean = false,  // the installation has to be upgraded
  ) {
    super(message);
  }
}

// short TTL so a replaced server is noticed without reloading the extension
const CACHE_TTL_MS = 60 * 1000;
const serverInfoCache: Map<string, { info: IRestServerInfo, fetchedAt: number }> = new Map();

interface IRestCredentials {
  tokenOnly:   boolean;
  clientToken: string;
  basicB64:    string;    // empty in token-only mode
}

// Stops before any request, like check_rest_settings in dist/shell/_rest_lib.sh: credentials that would go
// out unencrypted, a missing client token, a value that would end its header.
export function checkRestSettings(projectInfos: IProjectInfos): void {
  const tokenOnly = isTokenOnly(projectInfos);
  const urls = { REST_SQL_URL: projectInfos.restSqlUrl, ...(tokenOnly ? {} : { REST_OAUTH_TOKEN_URL: projectInfos.restOauthTokenUrl }) };

  for (const [name, url] of Object.entries(urls)) {
    if (!url) {
      throw new RestServerError(`${name} is missing`);
    }
  }

  if (!projectInfos.restAllowHttp) {
    for (const [name, url] of Object.entries(urls)) {
      if (/^\s*http:\/\//i.test(url ?? "")) {
        throw new RestServerError(`${name} uses http://, which sends the credentials unencrypted: use https://, or set REST_ALLOW_HTTP=TRUE to allow it`);
      }
    }
  }

  if (!projectInfos.restClientToken) {
    throw new RestServerError("The client token is missing: set REST_CLIENT_TOKEN to the value the rest_compile install script printed");
  }

  const secrets = { REST_CLIENT_TOKEN: projectInfos.restClientToken, ...(tokenOnly ? {} : { REST_OAUTH_BASIC_B64: basicB64Of(projectInfos) }) };
  for (const [name, value] of Object.entries(secrets)) {
    if (/[\r\n]/.test(value ?? "")) {
      throw new RestServerError(`${name} holds a line break`);
    }
  }

  if (projectInfos.restProxy) {
    try {
      parseProxyUrl(projectInfos.restProxy);
    } catch (e: any) {
      throw new RestServerError(e.message);
    }
  }
}

// the stored credential wins, otherwise the API key entered at the prompt
function basicB64Of(projectInfos: IProjectInfos): string | undefined {
  return projectInfos.dbAppPwd || CompileTaskStore.getInstance().appPwd;
}

function restCredentials(projectInfos: IProjectInfos): IRestCredentials {
  checkRestSettings(projectInfos);
  const tokenOnly = isTokenOnly(projectInfos);
  const basicB64 = tokenOnly ? "" : basicB64Of(projectInfos);
  if (!tokenOnly && !basicB64) {
    throw new RestServerError("No API key available");
  }
  return { tokenOnly, clientToken: projectInfos.restClientToken!, basicB64: basicB64 ?? "" };
}

// the "name: value" headers of the REST_HEADER_* variables, which the scripts send too
function customHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const variable of Object.keys(process.env).filter(name => name.startsWith("REST_HEADER_")).sort()) {
    const [, name, value] = /^([^:]+):\s*(.*)$/.exec(process.env[variable] ?? "") ?? [];
    if (name) {
      headers[name.trim().toLowerCase()] = value;
    }
  }
  return headers;
}

// Masks the secrets in a text that comes from a server, a proxy or Node.js
class SecretMask {
  private readonly secrets = new Set<string>();

  add(...values: (string | undefined)[]): void {
    for (const value of values.filter(v => !!v)) {
      this.secrets.add(value!);
      this.secrets.add(JSON.stringify(value).slice(1, -1));
    }
  }

  // the password of https://user:password@host, as written and decoded
  addUrlPassword(url: string | undefined): void {
    const password = /^(?:[a-z][a-z0-9+.-]*:\/\/)?[^:@/]*:(?!\/\/)(.+)@/i.exec(url ?? "")?.[1];
    this.add(password);
    try {
      this.add(password && decodeURIComponent(password));
    } catch {
      // a % that encodes nothing: the password as written is enough
    }
  }

  apply(text: string): string {
    // longest first, a secret may be part of another one
    return [...this.secrets].sort((a, b) => b.length - a.length).reduce((masked, secret) => masked.split(secret).join("***"), text);
  }
}

// Of an HTML page only its text, like rest_answer_text in dist/shell/_rest_lib.sh: to a browser's user-agent
// ORDS answers its own errors (a wrong URL, a refused access token) as a page of 450 KB.
function answerText(body: string): string {
  if (!/^\s*</.test(body)) {
    return body;
  }
  return body.replace(/<(style|script|title|footer)\b[^]*?<\/\1\s*>/gi, " ").replace(/<[^>]*>/g, " ");
}

// an answer as one line of a notification, the log gets all of it
function shortAnswer(body: string): string {
  const line = answerText(body).replace(/\s+/g, " ").trim();
  return line.length > 300 ? `${line.slice(0, 300)}...` : line;
}

function answerError(endpoint: string, status: number, body: string): RestServerError {
  return new RestServerError(`Unexpected answer from ${endpoint} (HTTP ${status}): ${shortAnswer(body) || "(empty)"}`, body);
}

function credentialsError(endpoint: string, status: number, body: string, hint: string): RestServerError {
  const message = parseObject(body)?.message;
  return new RestServerError(`${endpoint} rejected the credentials (HTTP ${status}): check ${hint}${typeof message === "string" ? `. The answer: ${shortAnswer(message)}` : ""}`, body);
}

function parseObject(body: string): Record<string, unknown> | undefined {
  try {
    const data = JSON.parse(body);
    return data !== null && typeof data === "object" ? data : undefined;
  } catch {
    return undefined;
  }
}

async function fetchAccessToken(projectInfos: IProjectInfos, credentials: IRestCredentials): Promise<string> {
  const url = projectInfos.restOauthTokenUrl ?? "";
  const { status, body } = await restRequest(url, {
    method: "POST",
    headers: { "authorization": `Basic ${credentials.basicB64}`, "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    proxy: projectInfos.restProxy,
    timeoutMs: ConfigurationManager.getRestCompileTokenMaxTime() * 1000,
    label: "OAuth token request",
  });
  if (status === 401 || status === 403) {
    throw credentialsError(url, status, body, "REST_OAUTH_BASIC_B64 (the OAuth client) and REST_OAUTH_TOKEN_URL");
  }
  const data = parseObject(body);
  if (status !== 200 || !data) {
    throw answerError(url, status, body);
  }
  if (typeof data.access_token !== "string" || !data.access_token) {
    // the answer may hold another token, so it is not shown
    throw new RestServerError(`The OAuth token answer of ${url} did not contain access_token`);
  }
  if (/[\r\n]/.test(data.access_token)) {
    throw new RestServerError(`The access token of ${url} holds a line break`);
  }
  return data.access_token;
}

async function fetchServerInfo(projectInfos: IProjectInfos, credentials: IRestCredentials, headers: Record<string, string>, mask: SecretMask): Promise<IRestServerInfo> {
  const url = `${rtrim(projectInfos.restSqlUrl ?? "", "/")}/compile`;
  const requestHeaders: Record<string, string> = { ...headers, "x-dbflow-token": credentials.clientToken };
  if (!credentials.tokenOnly) {
    const accessToken = await fetchAccessToken(projectInfos, credentials);
    mask.add(accessToken);
    requestHeaders["authorization"] = `Bearer ${accessToken}`;
  }

  const { status, body } = await restRequest(url, {
    method: "GET",
    headers: requestHeaders,
    proxy: projectInfos.restProxy,
    timeoutMs: ConfigurationManager.getRestCompileCompileMaxTime() * 1000,
    label: "REST compile endpoint request",
  });
  if (status === 401 || status === 403) {
    throw credentialsError(url, status, body, credentials.tokenOnly
      ? "REST_CLIENT_TOKEN, and that rest_compile was installed with install_no_oauth.sql"
      : "REST_CLIENT_TOKEN and REST_OAUTH_BASIC_B64 (the OAuth client)");
  }
  const data = parseObject(body);
  if (status !== 200 || data?.success !== true) {
    throw answerError(url, status, body);
  }
  return {
    // an installation older than 1.1.0 reports no api_level
    apiLevel: typeof data.api_level === "number" ? data.api_level : 0,
    version: typeof data.version === "string" ? data.version : undefined,
  };
}

// Reads version and api_level from GET <restSqlUrl>/compile. Throws a RestServerError when the settings, the
// credentials or the answer don't allow it; the level itself is not checked here (see requireRestServer).
export async function getRestServerInfo(projectInfos: IProjectInfos): Promise<IRestServerInfo> {
  const credentials = restCredentials(projectInfos);
  const headers = customHeaders();

  // everything that changes the answer; hashed, so the cache holds no secret
  const key = createHash("sha256").update(JSON.stringify([
    projectInfos.restSqlUrl, credentials, credentials.tokenOnly ? "" : projectInfos.restOauthTokenUrl, projectInfos.restProxy, headers,
  ])).digest("hex");
  const cached = serverInfoCache.get(key);
  if (cached && (Date.now() - cached.fetchedAt) < CACHE_TTL_MS) {
    return cached.info;
  }

  const mask = new SecretMask();
  mask.add(credentials.clientToken, credentials.basicB64, ...Object.values(headers));
  for (const url of [projectInfos.restProxy, projectInfos.restSqlUrl, projectInfos.restOauthTokenUrl]) {
    mask.addUrlPassword(url);
  }

  let info: IRestServerInfo;
  try {
    info = await fetchServerInfo(projectInfos, credentials, headers, mask);
  } catch (e: any) {
    // a new error: the original one may hold a secret in its message, stack or cause
    const known = e instanceof RestServerError;
    throw new RestServerError(
      mask.apply(known ? e.message : `Could not reach the REST endpoint: ${e?.message || e?.code || e}`),
      known && e.detail ? mask.apply(e.detail) : undefined,
    );
  }

  LoggingService.logInfo(`rest_compile server info: version=${info.version ?? "unknown"}, api_level=${info.apiLevel}`);
  // an answer below the minimum is asked again, so an upgrade counts at once
  if (info.apiLevel >= MIN_REST_API_LEVEL) {
    serverInfoCache.set(key, { info, fetchedAt: Date.now() });
  }
  return info;
}

// The check before the first REST call: like getRestServerInfo, and the installation has at least the minimum api_level.
export async function requireRestServer(projectInfos: IProjectInfos): Promise<IRestServerInfo> {
  const info = await getRestServerInfo(projectInfos);
  if (info.apiLevel < MIN_REST_API_LEVEL) {
    throw new RestServerError(
      `rest_compile on the server reports api_level ${info.apiLevel} (version ${info.version ?? "unknown"}), ` +
      `this dbFlux needs api_level ${MIN_REST_API_LEVEL} or higher. Please re-run the install script to upgrade.`,
      undefined, true);
  }
  return info;
}

// The gate of every command that starts a REST task: call it before the command does anything the server has to
// answer. Shows why the task can't run and returns false. Reads the current settings, like the task provider does,
// so a changed apply.env counts at once. A SQLNET project passes.
export async function restServerReady(context: ExtensionContext, feature: string): Promise<boolean> {
  const projectInfos = await getProjectInfos(context);
  if (projectInfos.dbConnMode !== "REST") {
    return true;
  }
  if (!projectInfos.isValid) {
    return false;    // getProjectInfos has shown what is missing
  }

  try {
    checkRestSettings(projectInfos);
    if (!await setAppPassword(projectInfos)) {
      return false;  // the user closed the API key prompt
    }
    await requireRestServer(projectInfos);
    return true;
  } catch (e: any) {
    LoggingService.logError(`${feature} over REST stopped: ${e.message}`, e instanceof RestServerError ? e.detail : e);
    const buttons = e instanceof RestServerError && e.offersInstallGuide ? ["Show Install Guide"] : [];
    window.showErrorMessage(`dbFlux: ${feature} over REST: ${e.message}`, ...buttons).then(selection => {
      if (selection) {
        commands.executeCommand("dbFlux.showRESTCompileGuide");
      }
    });
    return false;
  }
}
