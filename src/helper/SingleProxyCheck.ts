import { execFile } from "child_process";
import { window } from "vscode";
import { LoggingService } from "./LoggingService";
import { stripNumericPrefix } from "../provider/AbstractBashTaskProvider";

// SINGLE connects as plain DB_APP_USER, the schema folder is only a label (dbFlow docs/adr/0007).
// A leftover 3.3.x proxy setup (DB_APP_USER may still connect through to a user named like the folder)
// would now create the objects in DB_APP_USER. dbFlow stops in that case, dbFlux only warns, once per
// session and config, and never delays or blocks the compile.

export interface ISingleProxyCheckInput {
  projectMode:  string | undefined;
  dbConnMode:   string | undefined;
  dbAppUser:    string | undefined;
  dbTns:        string | undefined;
  // folder below db/ as it is in the path, e.g. "010_myschema"
  schemaFolder: string | undefined;
}

export interface ISingleProxyCheckTarget {
  // schema name (upper case) to look up as CLIENT in user_proxies
  schema: string;
  // identifies the check within a session, a changed config checks again
  key:    string;
}

export interface IProxyGrantConnection {
  cli:      string;
  user:     string;
  password: string;
  tns:      string;
}

// true: DB_APP_USER holds a proxy grant to schema, false: none, undefined: unknown (check failed)
export type ProxyGrantQuery = (connection: IProxyGrantConnection, schema: string) => Promise<boolean | undefined>;

// Pure decision: which schema has to be checked, undefined when no check is needed.
export function getSingleProxyCheckTarget(input: ISingleProxyCheckInput, checkedKeys: ReadonlySet<string>): ISingleProxyCheckTarget | undefined {
  if ((input.projectMode ?? "").toUpperCase() !== "SINGLE") {
    return undefined;
  }
  // REST has no SQLNET connection, so no check
  if ((input.dbConnMode ?? "SQLNET").toUpperCase() !== "SQLNET") {
    return undefined;
  }

  const appUser = (input.dbAppUser ?? "").trim().toUpperCase();
  const folder  = (input.schemaFolder ?? "").trim();
  // _setup/.setup run as admin, .hooks name the schema in the file name
  if (!appUser || !folder || folder.startsWith("_") || folder.startsWith(".")) {
    return undefined;
  }

  const schema = stripNumericPrefix(folder).toUpperCase();
  // only plain identifiers end up in the query
  if (!/^[A-Z][A-Z0-9_$#]*$/.test(schema) || schema === appUser) {
    return undefined;
  }

  const key = `${(input.dbTns ?? "").trim().toUpperCase()}|${appUser}|${schema}`;
  if (checkedKeys.has(key)) {
    return undefined;
  }

  return { schema, key };
}

export function buildSingleProxyWarning(schemaFolder: string, dbAppUser: string, schema: string): string {
  return `dbFlux: PROJECT_MODE=SINGLE connects as DB_APP_USER, so the objects of schema folder '${schemaFolder}' are created in ${dbAppUser}, not in ${schema}. `
       + `${dbAppUser} may still connect through to ${schema} (leftover proxy setup). `
       + `Set DB_APP_USER to the schema owner (${schema}) or switch to PROJECT_MODE=MULTI to keep proxy authentication.`;
}

const PROXY_COUNT_MARKER = "DBFLUX_PROXY_COUNT:";
const QUERY_TIMEOUT_MS = 30000;

// Runs one query with the configured CLI. Credentials go through stdin (/nolog + connect), not the command line.
export const queryProxyGrantWithCli: ProxyGrantQuery = (connection, schema) => {
  return new Promise((resolve) => {
    // a double quote can't be part of the quoted password of a connect string
    if (!connection.cli || !connection.user || !connection.password || !connection.tns || connection.password.includes('"')) {
      resolve(undefined);
      return;
    }

    const script = [
      "set heading off feedback off pagesize 0 verify off echo off",
      "whenever sqlerror exit failure",
      `connect ${connection.user}/"${connection.password}"@${connection.tns}`,
      `select '${PROXY_COUNT_MARKER}'||count(*) from user_proxies where client = '${schema}';`,
      "exit",
      "",
    ].join("\n");

    try {
      const child = execFile(connection.cli, ["-S", "/nolog"], { timeout: QUERY_TIMEOUT_MS, windowsHide: true }, (error, stdout) => {
        const match = new RegExp(`${PROXY_COUNT_MARKER}\\s*(\\d+)`).exec(String(stdout ?? ""));
        if (error || !match) {
          resolve(undefined);
          return;
        }
        resolve(Number.parseInt(match[1], 10) > 0);
      });
      child.stdin?.on("error", () => { /* CLI ended early, the callback resolves */ });
      child.stdin?.end(script);
    } catch {
      resolve(undefined);
    }
  });
};

export class SingleProxyCheck {
  private readonly checkedKeys = new Set<string>();

  constructor(
    private readonly query: ProxyGrantQuery = queryProxyGrantWithCli,
    private readonly warn: (message: string) => unknown = (message) => window.showWarningMessage(message),
  ) {}

  // Resolves true when the warning was shown. Never rejects, a failing check skips the warning.
  async run(input: ISingleProxyCheckInput, cli: string, password: string | undefined): Promise<boolean> {
    try {
      const target = getSingleProxyCheckTarget(input, this.checkedKeys);
      if (target === undefined) {
        return false;
      }
      // marked before the query, so parallel compiles and failed checks don't query again
      this.checkedKeys.add(target.key);

      const hasProxyGrant = await this.query({ cli, user: input.dbAppUser!, password: password ?? "", tns: input.dbTns ?? "" }, target.schema);
      if (hasProxyGrant !== true) {
        if (hasProxyGrant === undefined) {
          LoggingService.logDebug(`SINGLE proxy check for ${target.schema} skipped (query failed)`);
        }
        return false;
      }

      const message = buildSingleProxyWarning(input.schemaFolder!, input.dbAppUser!, target.schema);
      LoggingService.logWarning(message);
      void Promise.resolve(this.warn(message)).catch(() => undefined);
      return true;
    } catch (e) {
      LoggingService.logDebug(`SINGLE proxy check skipped: ${e}`);
      return false;
    }
  }

  // Fire and forget: the compile goes on right away.
  start(input: ISingleProxyCheckInput, cli: string, password: string | undefined): void {
    void this.run(input, cli, password);
  }
}

// one check state per extension session
export const singleProxyCheck = new SingleProxyCheck();
