// The REST settings of a project (dbFlow's apply.env, dbFlux's workspaceState and secrets): how a value
// is read and which source wins. The rules are the ones of dbFlow's lib.sh (dbFlow ADR 0002, rest_uses_oauth).

export type RestEnvironmentSetting = "REST_CLIENT_TOKEN" | "REST_OAUTH_BASIC_B64" | "REST_ALLOW_HTTP";

// A variable that exists in the environment wins over the stored value, even when it is empty.
// Only for reading: a value from the environment is never stored.
export function environmentWins(name: RestEnvironmentSetting, stored: string | undefined): string | undefined {
  return process.env[name] ?? stored;
}

// only FALSE (case ignored) turns OAuth off: a project without the setting uses OAuth
export function restUsesOauth(value: string | undefined): boolean {
  return value?.trim().toUpperCase() !== "FALSE";
}

// only TRUE (case ignored) allows http://
export function restAllowsHttp(value: string | undefined): boolean {
  return value?.trim().toUpperCase() === "TRUE";
}

// REST without OAuth: the client token is the only credential, there is no Basic B64 to ask for or to pass on
export function isTokenOnly(projectInfos: { dbConnMode: string | undefined, restUsesOauth: boolean }): boolean {
  return projectInfos.dbConnMode === "REST" && projectInfos.restUsesOauth === false;
}

export interface RestCredentials {
  label: string;
  description: string;
  usesOauth: string;     // the REST_USES_OAUTH value
}

// the REST credentials the initialization wizards offer
export const REST_CREDENTIALS: RestCredentials[] = [
  { label: "OAuth", description: "installed with install.sql", usesOauth: "TRUE" },
  { label: "Client token only", description: "installed with install_no_oauth.sql", usesOauth: "FALSE" },
];

// what the config panels show instead of a stored secret; sent back it means unchanged
export const SECRET_MASK = "••••••••";

// [scheme://]user:password@host
const proxyPassword = /^(['"]?(?:[a-z][a-z0-9+.-]*:\/\/)?[^:@/]*):(?!\/\/)(.+)@/i;

// the proxy URL as a config panel shows it, without its password
export function maskProxyPassword(proxy: string): string {
  return proxy.replace(proxyPassword, `$1:${SECRET_MASK}@`);
}

// the proxy URL the user entered, a masked password replaced by the one of the stored URL
export function unmaskProxyPassword(proxy: string, stored: string): string {
  const password = proxyPassword.exec(stored)?.[2];
  return password === undefined ? proxy : proxy.replace(SECRET_MASK, () => password);
}
