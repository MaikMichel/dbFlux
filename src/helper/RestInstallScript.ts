import * as fs from "fs";
import * as path from "path";

import { MIN_REST_API_DBFLOW_RELEASE, MIN_REST_API_LEVEL } from "./RestApiLevel";

// Where the rest_compile install script of a project comes from (dbFlow ADR 0005): from its .dbFlow submodule,
// because that script matches the apply.sh that talks to the server, otherwise from a pinned dbFlow release.

export const INSTALL_SCRIPTS = ["install.sql", "install_no_oauth.sql"] as const;
export type InstallScript = typeof INSTALL_SCRIPTS[number];

export function installScriptFor(usesOauth: boolean): InstallScript {
  return usesOauth ? "install.sql" : "install_no_oauth.sql";
}

export function otherInstallScript(script: InstallScript): InstallScript {
  return installScriptFor(script !== "install.sql");
}

// the copy dbFlow's setup.sh writes: the upload dialog of SQL Workshop doesn't show the hidden .dbFlow
export const SETUP_COPY_DIR = "db/_setup/rest_compile";
const SUBMODULE_DIR = ".dbFlow/scripts/setup/rest_compile";

const DOWNLOAD_TIMEOUT_MS = 60 * 1000;

interface ScriptInfo {
  apiLevel: number;
  version: string;
}

export type SetupCopy =
  | { state: "current" }
  | { state: "missing" }
  | { state: "otherMode" }
  | { state: "outdated", version: string | undefined };

export type InstallScriptSource =
  | { kind: "release" }                                  // no .dbFlow
  | { kind: "unreadable" }                               // .dbFlow without the script, or no level found in it
  | { kind: "tooOld", info: ScriptInfo }
  | { kind: "submodule", info: ScriptInfo, copy: SetupCopy };

// the constants of the package body; a comment that names them doesn't count
function parseInstallScript(content: string): ScriptInfo | undefined {
  const apiLevel = /^\s*c_api_level\s+constant\s[^:]*:=\s*(\d+)\s*;/im.exec(content)?.[1];
  const version = /^\s*c_version\s+constant\s[^:]*:=\s*'([^']+)'\s*;/im.exec(content)?.[1];
  return apiLevel !== undefined && version !== undefined ? { apiLevel: Number(apiLevel), version } : undefined;
}

function readInstallScript(file: string): ScriptInfo | undefined {
  try {
    return parseInstallScript(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function findSetupCopy(root: string, script: InstallScript, submoduleVersion: string): SetupCopy {
  const copy = path.join(root, SETUP_COPY_DIR, script);
  if (!fs.existsSync(copy)) {
    return { state: fs.existsSync(path.join(root, SETUP_COPY_DIR, otherInstallScript(script))) ? "otherMode" : "missing" };
  }
  const version = readInstallScript(copy)?.version;
  return version === submoduleVersion ? { state: "current" } : { state: "outdated", version };
}

// root is empty when no folder is open
export function findInstallScript(root: string, script: InstallScript): InstallScriptSource {
  if (!root || !fs.existsSync(path.join(root, ".dbFlow"))) {
    return { kind: "release" };
  }
  const info = readInstallScript(path.join(root, SUBMODULE_DIR, script));
  if (!info) {
    return { kind: "unreadable" };
  }
  if (info.apiLevel < MIN_REST_API_LEVEL) {
    return { kind: "tooOld", info };
  }
  return { kind: "submodule", info, copy: findSetupCopy(root, script, info.version) };
}

// never from a branch: a moving branch gives a script that matches neither dbFlux nor the project
async function downloadFromRelease(script: InstallScript): Promise<string> {
  const url = `https://raw.githubusercontent.com/MaikMichel/dbFlow/refs/tags/${MIN_REST_API_DBFLOW_RELEASE}/scripts/setup/rest_compile/${script}`;

  let status: number;
  let content: string;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    status = response.status;
    content = await response.text();
  } catch (err: any) {
    // fetch hides the reason (e.g. ENOTFOUND) in the cause
    throw new Error(`the download from ${url} failed: ${err.cause?.message || err.message}`, { cause: err });
  }

  if (status === 404) {
    throw new Error(`${script} of dbFlow ${MIN_REST_API_DBFLOW_RELEASE} was not found (HTTP 404 for ${url}). Is this dbFlow release published yet?`);
  }
  if (status !== 200) {
    throw new Error(`the download from ${url} failed with HTTP ${status}`);
  }

  const info = parseInstallScript(content);
  if (!info) {
    throw new Error(`the answer of ${url} is not a rest_compile install script`);
  }
  if (info.apiLevel < MIN_REST_API_LEVEL) {
    throw new Error(`the script of ${url} has api_level ${info.apiLevel}, dbFlux needs ${MIN_REST_API_LEVEL} or higher`);
  }
  return content;
}

// Saves an install script to destPath. The file is written only when the whole script is there,
// so a failure leaves no partial file and keeps an existing one.
export async function saveInstallScript(root: string, script: InstallScript, destPath: string): Promise<void> {
  const source = findInstallScript(root, script);
  if (source.kind === "unreadable" || source.kind === "tooOld") {
    throw new Error(`the script in .dbFlow is missing or older than dbFlow ${MIN_REST_API_DBFLOW_RELEASE}. Please update the dbFlow submodule first`);
  }
  const content = source.kind === "release" ? await downloadFromRelease(script) : fs.readFileSync(path.join(root, SUBMODULE_DIR, script), "utf8");

  const partFile = `${destPath}.${process.pid}-${Date.now()}.part`;
  try {
    fs.writeFileSync(partFile, content);
    fs.renameSync(partFile, destPath);
  } catch (err) {
    fs.rmSync(partFile, { force: true });
    throw err;
  }
}
