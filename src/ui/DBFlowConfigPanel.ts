import * as fs from "fs";
import * as Handlebars from "handlebars";
import * as path from "path";
import * as dotenv from "dotenv";
import { commands, ExtensionContext, ViewColumn, Webview, WebviewPanel, window, workspace } from "vscode";
import { decodePassword, encodedPasswordAssignmentValue, enteredAssignmentValue, envAssignmentValue, expressionAssignmentValue, expressionText, readEnvFile as readBashEnvFile, toExpression } from "../helper/EnvFile";
import { environmentWins, maskProxyPassword, restAllowsHttp, restUsesOauth, SECRET_MASK as PWD_MASK, unmaskProxyPassword } from "../helper/RestSettings";
import { defaultOrdsAlias, IRestUrlInputs, ordsAliasError, resolveRestUrls, splitRestUrls } from "../helper/RestUrls";
import { getWorkspaceRootPath } from "../helper/utilities";
import { refreshActiveProjectInfos, resolveProjectMode } from "../provider/AbstractBashTaskProvider";
import type { State } from "../provider/GenerateDBFlowProjectProvider";

type DBFlowEnv = Record<string, string>;
type InitializeCallback = (state: State) => Promise<void>;

// The templates only know a fixed set of settings. Everything the user maintains by hand in an
// existing file is carried over: keys in `preserved` (written by the template with defaults)
// take the existing line, all other keys that are not in `managed` are appended unchanged.
export function mergeEnvFile(rendered: string, existing: string | undefined, managed: string[], preserved: string[]): string {
  if (existing === undefined) {
    return rendered;
  }

  const keyOf = (line: string) => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=/.exec(line)?.[1];
  const oldLines = existing.split(/\r?\n/);
  const lines = rendered.split("\n");
  const renderedKeys = new Set(lines.map(keyOf).filter((k): k is string => !!k));
  const extra: string[] = [];

  for (const oldLine of oldLines) {
    const key = keyOf(oldLine);
    if (!key) {
      continue;
    }
    if (preserved.includes(key)) {
      const idx = lines.findIndex(l => keyOf(l) === key || new RegExp(`^#\\s*${key}=`).test(l));
      if (idx >= 0) {
        lines[idx] = oldLine;
      } else {
        extra.push(oldLine);
      }
    } else if (!managed.includes(key) && !renderedKeys.has(key)) {
      extra.push(oldLine);
    }
  }

  if (extra.length > 0) {
    while (lines.length > 0 && lines[lines.length - 1] === "") {
      lines.pop();
    }
    lines.push("", "# further settings kept from the previous file", ...extra, "");
  }
  return lines.join("\n");
}

// Keys of build.env the panel owns (rewritten) or keeps as the user maintains them.
// The schema and workspace names are the user's: the names derived from the project name are only
// for those the file (`existing`) does not have yet.
export function buildEnvKeys(projectType: string, existing: DBFlowEnv): { managed: string[], preserved: string[] } {
  const managed = ["PROJECT", "PROJECT_MODE", "BUILD_BRANCH", "CHANGELOG_SCHEMA"];
  const preserved = ["REMIND_ME", "INTENT_PREFIXES", "INTENT_NAMES", "INTENT_ELSE", "TICKET_MATCH", "TICKET_URL"];
  for (const key of ["WORKSPACE", "APP_SCHEMA", "DATA_SCHEMA", "LOGIC_SCHEMA"]) {
    // dbFlow builds every schema it finds in build.env, also in SINGLE mode: data and logic schema go
    const unused = projectType === "SINGLE" && (key === "DATA_SCHEMA" || key === "LOGIC_SCHEMA");
    (existing[key] && !unused ? preserved : managed).push(key);
  }
  return { managed, preserved };
}

const hasRestUrls = (state: Pick<State, "restSqlUrl" | "restOauthTokenUrl">) => !!(state.restSqlUrl || state.restOauthTokenUrl);

export class DBFlowConfigPanel {
  private static currentPanel?: DBFlowConfigPanel;
  private readonly panel: WebviewPanel;
  // apply.env values that refer to a variable, as written: shown and saved as they are
  private applyReferences: Record<string, string> = {};
  // prefix and ORDS alias as the page shows them, or as the last save in REST mode took them over:
  // the REST URLs are rebuilt only when the user changes one of them
  private shownRestInputs: IRestUrlInputs = { restUrlPrefix: "", restOrdsAlias: "" };

  static createOrShow(context: ExtensionContext, onInitialize: InitializeCallback): void {
    if (DBFlowConfigPanel.currentPanel) {
      DBFlowConfigPanel.currentPanel.panel.reveal();
      return;
    }

    const panel = window.createWebviewPanel(
      "dbFlowConfig",
      "dbFlow Configuration",
      ViewColumn.One,
      { enableScripts: true }
    );

    DBFlowConfigPanel.currentPanel = new DBFlowConfigPanel(panel, context, onInitialize);
  }

  private constructor(panel: WebviewPanel, context: ExtensionContext, onInitialize: InitializeCallback) {
    this.panel = panel;

    panel.onDidDispose(() => {
      DBFlowConfigPanel.currentPanel = undefined;
    });

    panel.webview.onDidReceiveMessage(async (msg) => {
      await this.handleMessage(msg, context, onInitialize);
    });

    this.getHtml(panel.webview).then(html => {
      panel.webview.html = html;
    });
  }

  private async getHtml(_webview: Webview): Promise<string> {
    const state = this.readState();
    this.shownRestInputs = { restUrlPrefix: state.restUrlPrefix, restOrdsAlias: state.restOrdsAlias };
    const ctx = {
      ...state,
      generateModeIsGenerate: state.generateMode === "generate",
      generateModeIsEnvOnly: state.generateMode === "envOnly",
      generateModeIsApplyOnly: state.generateMode === "applyOnly",
      connModeIsRest: state.connMode === "REST",
      projectModeIsSingle: state.projectType === "SINGLE",
      projectModeIsMulti: state.projectType === "MULTI",
      projectModeIsFlex: state.projectType === "FLEX",
      projectModeDetected: state.projectModeDetected && fs.existsSync(this.buildEnvPath()),
      changelogEnabled: state.createChangelogs === "Yes",
      includeDefaultToolsEnabled: state.includeDefaultTools === "Yes",
      clearSchemaOnInitEnabled: state.clearSchemaOnInit === "YES",
      restUsesOauthEnabled: state.restUsesOauth !== "FALSE",
      sqlcliIsSqlcl: state.sqlcli === "sqlcl",
      dbAdminPwd: state.dbAdminPwd ? PWD_MASK : "",
      dbAppPwd: state.dbAppPwd ? PWD_MASK : "",
      restOauthBasicB64: state.restOauthBasicB64 ? PWD_MASK : "",
      restClientToken: state.restClientToken ? PWD_MASK : "",
      // without URLs the alias is a default that follows the app schema
      restUrlsExist: hasRestUrls(state),
      restAllowHttpEnabled: state.restAllowHttp === "TRUE",
      restProxy: this.shownProxy(state.restProxy),
      buildEnvExists: fs.existsSync(this.buildEnvPath()),
    };

    const tmplPath = path.resolve(__dirname, "..", "..", "dist", "templates", "dbflow_config.tmpl.html")
      .split(path.sep).join("/");
    const template = Handlebars.compile(fs.readFileSync(tmplPath, "utf8"));
    return template(ctx);
  }

  private async handleMessage(msg: any, context: ExtensionContext, onInitialize: InitializeCallback): Promise<void> {
    if (msg.command !== "save" && msg.command !== "saveAndInitialize") {
      return;
    }

    const previous = this.readState();
    const state = this.normalizeMessage(msg, previous);
    const validationError = this.validateState(state, msg.command === "saveAndInitialize");

    if (validationError) {
      this.panel.webview.postMessage({ type: "saveResult", success: false, message: validationError });
      return;
    }

    this.writeEnvFiles(state, previous);
    if (state.connMode === "REST") {
      this.shownRestInputs = { restUrlPrefix: state.restUrlPrefix, restOrdsAlias: state.restOrdsAlias };
    }
    this.panel.webview.postMessage({ type: "saveResult", success: true, message: "dbFlow configuration saved." });

    if (msg.command === "saveAndInitialize" && state.applyOnly !== "YES") {
      await onInitialize(state);
      return;
    }

    const applied = await refreshActiveProjectInfos(context);
    const sel = await window.showInformationMessage(applied ? "dbFlow configuration saved and applied." : "dbFlow configuration saved.", "Reload Window");
    if (sel) {
      commands.executeCommand("workbench.action.reloadWindow");
    }
  }

  private readState(): State & { generateMode: string, projectModeDetected: boolean } {
    const build = this.readEnvFile(this.buildEnvPath());
    // apply.env is read like bash sources it (dbFlow sources build.env first); a value that
    // refers to a variable stays as written, so saving never replaces it by its value
    const applyFile = readBashEnvFile(this.applyEnvPath(), { ...process.env, ...build });
    this.applyReferences = applyFile.references;
    const apply: DBFlowEnv = { ...applyFile.values, ...applyFile.references };
    const projectName = build.PROJECT || workspace.name || "myproject";
    const connMode = this.normalizeConnMode(apply.CONN_MODE || "SQLNET");
    // same resolution as the loader: without a stored PROJECT_MODE show the mode detected from the db/ folders
    const resolved = resolveProjectMode(build.PROJECT_MODE, connMode, {
      appSchema:   build.APP_SCHEMA,
      logicSchema: build.LOGIC_SCHEMA,
      dataSchema:  build.DATA_SCHEMA,
    });
    const projectType = this.normalizeProjectMode(resolved.projectMode);
    const restWorkspace = apply.REST_WORKSPACE || build.WORKSPACE || projectName;
    const restSqlUrl = apply.REST_SQL_URL || "";
    const restOauthTokenUrl = apply.REST_OAUTH_TOKEN_URL || "";
    const restAppSchema = apply.REST_APP_SCHEMA || build.APP_SCHEMA || projectName;
    const { prefix: restUrlPrefix, alias } = splitRestUrls({ restSqlUrl, restOauthTokenUrl });

    return {
      title: "dbFlow Configuration",
      step: 0,
      totalSteps: 0,
      generateMode: "generate",
      projectModeDetected: resolved.detected,
      connMode,
      projectName,
      projectType,
      buildBranch: build.BUILD_BRANCH || "build",
      createChangelogs: build.CHANGELOG_SCHEMA ? "Yes" : "No",
      changeLogSchema: build.CHANGELOG_SCHEMA || this.defaultChangelogSchema(projectName, projectType),
      dbConnection: apply.DB_TNS || "localhost:1521/freepdb1",
      dbAdminUser: apply.DB_ADMIN_USER || "sys",
      dbAdminPwd: this.decodePasswordValue("DB_ADMIN_PWD", apply.DB_ADMIN_PWD || ""),
      dbAppUser: apply.DB_APP_USER || this.defaultDbAppUser(projectName, projectType),
      dbAppPwd: this.decodePasswordValue("DB_APP_PWD", apply.DB_APP_PWD || ""),
      depotPath: apply.DEPOT_PATH || "_depot",
      stageBranch: apply.STAGE || "develop",
      sqlcli: apply.SQLCLI || "sqlplus",
      includeDefaultTools: "Yes",
      defaultApps: "",
      defaulsModules: "",
      logtopath: apply.LOG_PATH || "_logs",
      clearSchemaOnInit: this.normalizeYesNo(apply.CLEAR_SCHEMA_ON_INIT || "NO"),
      envOnly: "NO",
      applyOnly: "NO",
      restWorkspace,
      restAppSchema,
      restUrlPrefix,
      restOrdsAlias: alias ?? defaultOrdsAlias(restAppSchema),
      restSqlUrl,
      restOauthTokenUrl,
      // dbFlow 4.0.0 reads APP_ID_MAP, in SQLNET too; REST_APP_ID_MAP is the name dbFlux wrote before
      restAppIdMap: apply.APP_ID_MAP || (connMode === "REST" && apply.REST_APP_ID_MAP) || "",
      restOauthBasicB64: apply.REST_OAUTH_BASIC_B64 || "",
      // the value behind a reference: a checkbox cannot show the reference itself
      restUsesOauth: restUsesOauth(applyFile.values.REST_USES_OAUTH) ? "TRUE" : "FALSE",
      restClientToken: apply.REST_CLIENT_TOKEN || "",
      restAllowHttp: restAllowsHttp(applyFile.values.REST_ALLOW_HTTP) ? "TRUE" : "FALSE",
      // an expression (see EnvFile), so a part of it can change while its variables stay
      restProxy: applyFile.expressions.REST_PROXY || "",
    };
  }

  private normalizeMessage(msg: any, previous: State): State {
    const projectName = (msg.projectName || previous.projectName || workspace.name || "myproject").trim();
    const connMode = this.normalizeConnMode(msg.connMode || previous.connMode);
    const projectType = connMode === "REST" ? "SINGLE" : this.normalizeProjectMode(msg.projectType || previous.projectType);
    // an emptied field is unchanged
    const shown = this.shownRestInputs;
    const restUrlPrefix = (msg.restUrlPrefix || shown.restUrlPrefix).trim();
    const restWorkspace = (msg.restWorkspace || previous.restWorkspace || projectName).trim();
    const restAppSchema = msg.restAppSchema || previous.restAppSchema || projectName;
    const restOrdsAlias = (msg.restOrdsAlias ?? "").trim() || (hasRestUrls(previous) ? shown.restOrdsAlias : defaultOrdsAlias(restAppSchema));
    const restUsesOauthValue = this.checkedOrPrevious(msg.restUsesOauth, previous.restUsesOauth);
    // SQLNET hides the fields and keeps the URLs of the file
    const { restSqlUrl, restOauthTokenUrl } = connMode === "REST"
      ? resolveRestUrls(previous, shown, { restUrlPrefix, restOrdsAlias }, restUsesOauthValue === "TRUE")
      : previous;
    const generateMode = msg.generateMode || "generate";

    return {
      title: "dbFlow Configuration",
      step: 0,
      totalSteps: 0,
      connMode,
      projectName,
      projectType,
      buildBranch: msg.buildBranch || previous.buildBranch || "build",
      createChangelogs: msg.createChangelogs ? "Yes" : "No",
      changeLogSchema: msg.changeLogSchema || this.defaultChangelogSchema(projectName, projectType),
      dbConnection: msg.dbConnection || previous.dbConnection || "localhost:1521/freepdb1",
      dbAdminUser: msg.dbAdminUser || previous.dbAdminUser || "sys",
      dbAdminPwd: this.unmaskPassword(msg.dbAdminPwd, previous.dbAdminPwd),
      dbAppUser: msg.dbAppUser || this.defaultDbAppUser(projectName, projectType),
      dbAppPwd: this.unmaskPassword(msg.dbAppPwd, previous.dbAppPwd),
      depotPath: msg.depotPath || previous.depotPath || "_depot",
      stageBranch: msg.stageBranch || previous.stageBranch || "develop",
      sqlcli: msg.sqlcli || previous.sqlcli || "sqlplus",
      includeDefaultTools: msg.includeDefaultTools ? "Yes" : "No",
      defaultApps: msg.defaultApps || "",
      defaulsModules: msg.defaulsModules || "",
      logtopath: msg.logtopath || previous.logtopath || "_logs",
      clearSchemaOnInit: msg.clearSchemaOnInit ? "YES" : "NO",
      envOnly: generateMode === "envOnly" ? "YES" : "NO",
      applyOnly: generateMode === "applyOnly" ? "YES" : "NO",
      restWorkspace,
      restAppSchema,
      restUrlPrefix,
      restOrdsAlias,
      restSqlUrl,
      restOauthTokenUrl,
      // SQLNET hides the field and keeps the map of the file
      restAppIdMap: connMode === "REST" ? (msg.restAppIdMap ?? "").trim() : previous.restAppIdMap,
      restOauthBasicB64: this.unmaskPassword(msg.restOauthBasicB64, previous.restOauthBasicB64),
      restUsesOauth: restUsesOauthValue,
      // only a newly entered token: the stored one stays in apply.env as it is written there
      restClientToken: connMode === "REST" && msg.restClientToken !== PWD_MASK ? (msg.restClientToken ?? "").trim() : "",
      restAllowHttp: this.checkedOrPrevious(msg.restAllowHttp, previous.restAllowHttp),
      restProxy: this.enteredProxy(msg.restProxy, previous.restProxy),
    };
  }

  private validateState(state: State, shouldInitialize: boolean): string | undefined {
    if (!this.isValidName(state.projectName)) {
      return "Project name must start with a letter, contain only letters, numbers, and underscores, and be at least 3 characters.";
    }
    if (state.connMode !== "SQLNET" && state.connMode !== "REST") {
      return "Connection mode must be SQLNET or REST.";
    }
    if (state.connMode === "REST" && state.projectType !== "SINGLE") {
      return "REST mode supports only SingleSchema projects.";
    }
    if (!state.buildBranch || !state.depotPath || !state.stageBranch || !state.sqlcli || !state.logtopath) {
      return "Build branch, depot path, stage, SQLCLI, and log path are required.";
    }
    if (state.applyOnly === "YES" && !fs.existsSync(this.buildEnvPath())) {
      return "Apply.env only mode requires an existing build.env.";
    }
    if (state.connMode === "SQLNET" && (!state.dbConnection || !state.dbAppUser || !state.dbAdminUser)) {
      return "SQLNET mode requires DB connection, deployment user, and admin user.";
    }
    if (state.connMode === "REST" && (!state.restSqlUrl || !state.restWorkspace || !state.restAppSchema)) {
      return state.restUsesOauth === "TRUE"
        ? "REST mode requires REST URLs, workspace, app schema, and OAuth Basic B64."
        : "REST mode requires REST URL, workspace, and app schema.";
    }
    const aliasError = ordsAliasError(state.restOrdsAlias);
    if (state.connMode === "REST" && aliasError) {
      return aliasError;
    }
    if (state.connMode === "REST" && state.restUsesOauth === "TRUE"
        && (!state.restOauthTokenUrl || !environmentWins("REST_OAUTH_BASIC_B64", state.restOauthBasicB64))) {
      return "REST mode requires REST URLs, workspace, app schema, and OAuth Basic B64.";
    }
    if (/[\r\n]/.test(state.restClientToken + state.restProxy)) {
      return "The client token and the proxy must not contain a line break.";
    }
    if (shouldInitialize && state.applyOnly === "YES") {
      return "Apply.env only mode can only be saved, not initialized.";
    }

    return undefined;
  }

  private readFileIfExists(file: string): string | undefined {
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
  }

  private writeEnvFiles(state: State, previous: State): void {
    // the user may maintain these by hand (quoting, references, comments): only a change in the panel rewrites the line
    const restChanged: Record<string, boolean> = {
      REST_SQL_URL:         state.restSqlUrl !== previous.restSqlUrl,
      REST_OAUTH_TOKEN_URL: state.restOauthTokenUrl !== previous.restOauthTokenUrl,
      REST_USES_OAUTH:   state.restUsesOauth !== previous.restUsesOauth,
      REST_CLIENT_TOKEN: state.restClientToken !== "",
      REST_ALLOW_HTTP:   state.restAllowHttp !== previous.restAllowHttp,
      REST_PROXY:        state.restProxy !== previous.restProxy,
    };
    const restKeys = (changed: boolean) => Object.keys(restChanged).filter(key => (state.connMode === "REST" && restChanged[key]) === changed);
    if (state.applyOnly !== "YES") {
      const { managed: buildManaged, preserved: buildPreserved } = buildEnvKeys(state.projectType, this.readEnvFile(this.buildEnvPath()));
      fs.writeFileSync(this.buildEnvPath(), mergeEnvFile(
        this.renderBuildEnv(state),
        this.readFileIfExists(this.buildEnvPath()),
        buildManaged,
        buildPreserved
      ));
    }
    fs.writeFileSync(this.applyEnvPath(), mergeEnvFile(
      this.renderApplyEnv(state, previous),
      this.readFileIfExists(this.applyEnvPath()),
      ["CONN_MODE", "REST_APP_SCHEMA", "REST_WORKSPACE", "REST_APP_ID_MAP", ...(state.connMode === "REST" ? ["APP_ID_MAP"] : []), "REST_OAUTH_BASIC_B64", ...restKeys(true),
       "DB_TNS", "DB_APP_USER", "DB_APP_PWD", "DB_ADMIN_USER", "DB_ADMIN_PWD", "DEPOT_PATH", "STAGE", "SQLCLI", "CLEAR_SCHEMA_ON_INIT", "LOG_PATH",
       // never in a dbFlow release, replaced by CLEAR_SCHEMA_ON_INIT: dropped on save
       "DO_NOT_CLEAR_SCHEMA_ON_INIT"],
      ["APP_OFFSET", "TEAMS_WEBHOOK_URL", ...restKeys(false), "VAR_LIST"]
    ));
  }

  private renderBuildEnv(state: State): string {
    const lines = [
      "# project name",
      `PROJECT=${state.projectName}`,
      "",
      "",
    ];

    if (state.projectType === "MULTI") {
      lines.push(
        "# In MultiSchema Mode, we have a classic 3 Tier model",
        "PROJECT_MODE=MULTI",
        `APP_SCHEMA=${state.projectName}_app`,
        `DATA_SCHEMA=${state.projectName}_data`,
        `LOGIC_SCHEMA=${state.projectName}_logic`,
      );
    } else if (state.projectType === "FLEX") {
      lines.push(
        "# In FlexSchema Mode, you have to create the schemas by your own",
        "# and don't forget to grant connect through proxy_user ",
        "PROJECT_MODE=FLEX",
      );
    } else {
      lines.push(
        "# In SingleSchema Mode, we have a only one schema",
        "PROJECT_MODE=SINGLE",
        `APP_SCHEMA=${state.projectName}`,
      );
    }

    if (state.projectType !== "FLEX") {
      lines.push("", "", "# workspace app belongs to", `WORKSPACE=${state.projectName}`, "");
    }

    lines.push(
      "",
      "# Name of the branch, where release tests are build",
      `BUILD_BRANCH=${state.buildBranch}`,
      "",
      "",
      "# Generate a changelog with these settings",
      "# When template.sql file found in reports/changelog then it will be",
      "# executed on apply with the CHANGELOG_SCHEMA .",
      "# The changelog itself is structured using INTENT_PREFIXES to look",
      "# for in commits and to place them in corresponding INTENT_NAMES inside",
      "# the file itself. You can define a regexp in TICKET_MATCH to look for",
      "# keys to link directly to your ticketsystem using TICKET_URL",
    );

    if (state.createChangelogs === "Yes") {
      lines.push(
        `CHANGELOG_SCHEMA=${state.changeLogSchema}`,
        "INTENT_PREFIXES=( Feat Fix )",
        "INTENT_NAMES=( Features Fixes )",
        "INTENT_ELSE=\"Others\"",
        "TICKET_MATCH=\"[A-Z]\\+-[0-9]\\+\"",
        "TICKET_URL=\"https://url-to-your-issue-tracker-like-jira/browse\"",
      );
    } else {
      lines.push(
        "# copy template to reports/changelog folder",
        "# cp .dbFlow/scripts/changelog_template.sql reports/changelog/template.sql",
        "# CHANGELOG_SCHEMA=PROCESSING_SCHEMA",
        "# INTENT_PREFIXES=( Feat Fix )",
        "# INTENT_NAMES=( Features Fixes )",
        "# INTENT_ELSE=\"Others\"",
        "# TICKET_MATCH=\"[A-Z]\\+-[0-9]\\+\"",
        "# TICKET_URL=\"https://url-to-your-issue-tracker-like-jira/browse\"",
      );
    }

    lines.push("", "# Set a personal reminder, which will ask you to proceed", "REMIND_ME=\"\"", "");
    return lines.join("\n");
  }

  // the map of a REST project that has it only as REST_APP_ID_MAP, when this save switches to SQLNET:
  // dbFlow uses APP_ID_MAP there too, but the field is hidden, so the map comes from the file
  private oldAppIdMap(state: State, previous: State): string | undefined {
    if (state.connMode === "REST" || previous.connMode !== "REST" || this.readEnvFile(this.applyEnvPath()).APP_ID_MAP) {
      return undefined;
    }
    return previous.restAppIdMap || undefined;
  }

  private appIdMapLine(appIdMap: string): string {
    // a map with a variable is shown as written, with its quotes
    return `APP_ID_MAP=${/["'\\]/.test(appIdMap) ? enteredAssignmentValue(appIdMap) : `"${appIdMap}"`}`;
  }

  private renderApplyEnv(state: State, previous: State): string {
    const lines = ["# Connection Mode", `CONN_MODE=${state.connMode}`, ""];

    if (state.connMode === "REST") {
      lines.push(
        "# REST Connection",
        `REST_SQL_URL=${enteredAssignmentValue(state.restSqlUrl)}`,
        `REST_APP_SCHEMA=${enteredAssignmentValue(state.restAppSchema)}`,
        `REST_WORKSPACE=${enteredAssignmentValue(state.restWorkspace)}`,
      );
      if (state.restAppIdMap) {
        lines.push(this.appIdMapLine(state.restAppIdMap));
      } else {
        lines.push("# APP_ID_MAP=\"100:200,101:201\"");
      }
      lines.push(
        `REST_OAUTH_TOKEN_URL=${enteredAssignmentValue(state.restOauthTokenUrl)}`,
        `REST_OAUTH_BASIC_B64=${enteredAssignmentValue(this.preserveValue(state.restOauthBasicB64, previous.restOauthBasicB64))}`,
        `REST_USES_OAUTH=${state.restUsesOauth}`,
        state.restAllowHttp === "TRUE" ? "REST_ALLOW_HTTP=TRUE" : "# REST_ALLOW_HTTP=TRUE  # allows http:// URLs, which send the credentials unencrypted",
        `REST_PROXY=${expressionAssignmentValue(state.restProxy)}`,
        state.restClientToken
          ? `REST_CLIENT_TOKEN=${envAssignmentValue(state.restClientToken)}`
          : "# REST_CLIENT_TOKEN=  # set to the value the rest_compile install script prints once in its output (exec rest_compile.rotate_client_token for a new one)",
        "",
      );
    } else {
      lines.push(
        "# DB Connection",
        `DB_TNS=${enteredAssignmentValue(state.dbConnection)}`,
        "",
        "# Deployment User",
        `DB_APP_USER=${enteredAssignmentValue(state.dbAppUser)}`,
        `DB_APP_PWD=${this.encodePasswordValue("DB_APP_PWD", state.dbAppPwd, previous.dbAppPwd)}`,
        "",
        "# SYS/ADMIN Pass",
        `DB_ADMIN_USER=${enteredAssignmentValue(state.dbAdminUser)}`,
        `DB_ADMIN_PWD=${this.encodePasswordValue("DB_ADMIN_PWD", state.dbAdminPwd, previous.dbAdminPwd)}`,
        "",
      );
      const oldAppIdMap = this.oldAppIdMap(state, previous);
      if (oldAppIdMap !== undefined) {
        lines.push(this.appIdMapLine(oldAppIdMap), "");
      }
    }

    lines.push(
      "# Path to Depot",
      `DEPOT_PATH=${enteredAssignmentValue(state.depotPath)}`,
      "",
      "# Stage mapped to source branch ( develop test master )",
      "# this is used to get artifacts from depot_path",
      `STAGE=${enteredAssignmentValue(state.stageBranch)}`,
      "",
      "",
      "# ADD this to original APP-NUM",
      "APP_OFFSET=0",
      "",
      "# Scripts are executed with",
      `SQLCLI=${enteredAssignmentValue(state.sqlcli)}`,
      "",
      "# On init deployments clear target schema(s) only when explicitly enabled",
      `CLEAR_SCHEMA_ON_INIT=${state.clearSchemaOnInit}`,
      "",
      "# TEAMS Channel to Post to on success",
      "TEAMS_WEBHOOK_URL=",
      "",
      "# Path to pace logs and artifacts into after installation",
      `LOG_PATH=${enteredAssignmentValue(state.logtopath)}`,
      "",
      "# List of Environment Vars to inject into global hooks, separated by colons",
      "# VAR_LIST=\"LOG_PATH:STAGE:DEPOT_PATH\"",
      "",
    );

    return lines.join("\n");
  }

  private readEnvFile(file: string): DBFlowEnv {
    if (!fs.existsSync(file)) {
      return {};
    }

    return dotenv.parse(fs.readFileSync(file));
  }

  private buildEnvPath(): string {
    return path.join(getWorkspaceRootPath(), "build.env");
  }

  private applyEnvPath(): string {
    return path.join(getWorkspaceRootPath(), "apply.env");
  }

  private normalizeConnMode(value: string): string {
    const mode = (value || "SQLNET").toUpperCase();
    return mode === "REST" ? "REST" : "SQLNET";
  }

  private normalizeProjectMode(value: string): string {
    const mode = (value || "SINGLE").toUpperCase();
    if (mode === "M" || mode === "MULTI") {
      return "MULTI";
    }
    if (mode === "F" || mode === "FLEX") {
      return "FLEX";
    }
    return "SINGLE";
  }

  private normalizeYesNo(value: string): string {
    return ["Y", "YES"].includes((value || "NO").toUpperCase()) ? "YES" : "NO";
  }

  private defaultDbAppUser(projectName: string, projectType: string): string {
    return projectType === "SINGLE" ? projectName : `${projectName}_depl`;
  }

  private defaultChangelogSchema(projectName: string, projectType: string): string {
    return projectType === "SINGLE" ? projectName : `${projectName}_app`;
  }

  private isValidName(value: string): boolean {
    return /^[a-zA-Z][a-zA-Z0-9_]*$/.test(value) && value.length >= 3;
  }

  // a checkbox the page did not send is unchanged
  private checkedOrPrevious(checked: boolean | undefined, previous: string): string {
    return checked === undefined ? previous : (checked ? "TRUE" : "FALSE");
  }

  private unmaskPassword(value: string, previous: string): string {
    if (!value || value === PWD_MASK) {
      return previous || "";
    }
    return value;
  }

  // the proxy as the page shows it: variables as ${NAME}, the password, or the variable it comes from, masked
  private shownProxy(expression: string): string {
    return expressionText(maskProxyPassword(expression));
  }

  // the expression of the proxy the page sent back; the masked password is the stored one, its variables included
  private enteredProxy(entered: string | undefined, previous: string): string {
    if (entered === undefined || entered.trim() === this.shownProxy(previous)) {
      return previous;
    }
    return unmaskProxyPassword(toExpression(entered.trim()), previous);
  }

  private preserveValue(value: string, previous: string): string {
    if (!value || value === PWD_MASK) {
      return previous === PWD_MASK ? "" : previous;
    }
    return value;
  }

  // written like dbFlow's setup.sh: NAME="!<base64>", byte-compatible with encode_pwd;
  // an unchanged reference to a variable (${CI_SECRET}) is written as it was
  private encodePasswordValue(name: string, value: string, previous: string): string {
    const resolved = this.preserveValue(value, previous);
    if (!resolved) {
      return "";
    }
    if (this.applyReferences[name] !== undefined && resolved === this.applyReferences[name]) {
      return resolved;
    }
    return encodedPasswordAssignmentValue(resolved);
  }

  private decodePasswordValue(name: string, value: string): string {
    return this.applyReferences[name] !== undefined ? value : decodePassword(value);
  }

  dispose(): void {
    this.panel.dispose();
  }
}
