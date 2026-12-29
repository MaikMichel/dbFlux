import * as fs from "fs";
import * as Handlebars from "handlebars";
import * as path from "path";
import { commands, ExtensionContext, Uri, ViewColumn, Webview, WebviewPanel, window } from "vscode";
import { applyRestSettings, getDBFlowMode, getDBFolderPath, getSchemaFolders, getStoredOrInferredProjectMode, IProjectInfos, refreshActiveProjectInfos } from "../provider/AbstractBashTaskProvider";
import { refuseCommand } from "../helper/ModeGuard";
import { requireRestServer } from "../helper/RestApiUtils";
import { environmentWins, maskProxyPassword, restAllowsHttp, restUsesOauth, SECRET_MASK as PWD_MASK, unmaskProxyPassword } from "../helper/RestSettings";
import { stripNumericPrefix } from "../helper/SchemaFolder";
import { LoggingService } from "../helper/LoggingService";
import { getWorkspaceRootPath } from "../helper/utilities";
import { createProjectFolders, hasProjectStructure, ISetupScriptOptions, ProjectFolderType, setupScriptsProblem, writeSetupScripts } from "../wizards/InitializeProjectWizard";

export class DBFluxConfigPanel {
  private static currentPanel?: DBFluxConfigPanel;
  private readonly panel: WebviewPanel;

  static createOrShow(context: ExtensionContext): void {
    if (DBFluxConfigPanel.currentPanel) {
      DBFluxConfigPanel.currentPanel.panel.reveal();
      return;
    }

    const panel = window.createWebviewPanel(
      "dbFluxConfig",
      "dbFlux Configuration",
      ViewColumn.One,
      { enableScripts: true }
    );

    DBFluxConfigPanel.currentPanel = new DBFluxConfigPanel(panel, context);
  }

  private constructor(panel: WebviewPanel, context: ExtensionContext) {
    this.panel = panel;

    panel.onDidDispose(() => {
      DBFluxConfigPanel.currentPanel = undefined;
    });

    panel.webview.onDidReceiveMessage(async (msg) => {
      await this.handleMessage(msg, context);
    });

    this.getHtml(panel.webview, context).then(html => {
      panel.webview.html = html;
    });
  }

  private async getHtml(_webview: Webview, context: ExtensionContext): Promise<string> {
    const connMode    = context.workspaceState.get<string>("dbFlux_CONN_MODE") ?? "SQLNET";
    const onlySchema  = this.onlySchemaOfNewProject(context);
    const projectMode = onlySchema ? "SINGLE" : getStoredOrInferredProjectMode(context);
    const prefix      = getWorkspaceRootPath() + "|";

    const appPwd   = await context.secrets.get(prefix + "dbFlux_DB_APP_PWD");
    const oauthB64 = await context.secrets.get(prefix + "dbFlux_REST_OAUTH_BASIC_B64");

    const clientToken = await context.secrets.get(prefix + "dbFlux_REST_CLIENT_TOKEN");

    const ctx = {
      connModeIsRest:     connMode === "REST",
      projectName:        context.workspaceState.get<string>("dbFlux_PROJECT") ?? "",
      projectModeIsSingle: projectMode === "SINGLE",
      projectModeIsMulti:  projectMode === "MULTI",
      projectModeIsFlex:   projectMode === "FLEX",
      projectModeDetected: context.workspaceState.get<string>("dbFlux_PROJECT_MODE") === undefined,
      // REST
      restSqlUrl:        context.workspaceState.get<string>("dbFlux_REST_SQL_URL") ?? "",
      restOauthTokenUrl: context.workspaceState.get<string>("dbFlux_REST_OAUTH_TOKEN_URL") ?? "",
      restWorkspace:     context.workspaceState.get<string>("dbFlux_REST_WORKSPACE") ?? "",
      restAppSchema:     context.workspaceState.get<string>("dbFlux_REST_APP_SCHEMA") ?? "",
      restOauthBasicB64: oauthB64 ? PWD_MASK : "",
      restUsesOauthEnabled: restUsesOauth(context.workspaceState.get<string>("dbFlux_REST_USES_OAUTH")),
      restClientToken:   clientToken ? PWD_MASK : "",
      // no field is required that the environment fills
      restClientTokenRequired: !process.env.REST_CLIENT_TOKEN,
      restAllowHttpEnabled: restAllowsHttp(context.workspaceState.get<string>("dbFlux_REST_ALLOW_HTTP")),
      restProxy:         maskProxyPassword(context.workspaceState.get<string>("dbFlux_REST_PROXY") ?? ""),
      restAppIdMap:      context.workspaceState.get<string>("dbFlux_REST_APP_ID_MAP") ?? "",
      // SQLNET
      dbTns:       context.workspaceState.get<string>("dbFlux_DB_TNS") ?? "",
      dbAppUser:   context.workspaceState.get<string>("dbFlux_DB_APP_USER") ?? "",
      dbAppPwd:    appPwd ? PWD_MASK : "",
      dbAdminUser: context.workspaceState.get<string>("dbFlux_DB_ADMIN_USER") ?? "",
      workspace:   context.workspaceState.get<string>("dbFlux_WORKSPACE") ?? "",
      appSchema:   context.workspaceState.get<string>("dbFlux_APP_SCHEMA") ?? onlySchema ?? "",
      dataSchema:  context.workspaceState.get<string>("dbFlux_DATA_SCHEMA") ?? "",
      logicSchema: context.workspaceState.get<string>("dbFlux_LOGIC_SCHEMA") ?? "",
    };

    const tmplPath = path.resolve(__dirname, "..", "..", "dist", "templates", "dbflux_config.tmpl.html")
      .split(path.sep).join("/");
    const template = Handlebars.compile(fs.readFileSync(tmplPath, "utf8"));
    return template(ctx);
  }

  // The schema of the only folder below db/ while nothing is configured yet, for example in a clone: only a
  // suggestion for the panel. A configured project keeps the detected mode, it decides the connection user.
  private onlySchemaOfNewProject(context: ExtensionContext): string | undefined {
    if (context.workspaceState.get<string>("dbFlux_mode") !== undefined) {
      return undefined;
    }
    try {
      const folders = getSchemaFolders(getDBFolderPath());
      return folders.length === 1 ? stripNumericPrefix(folders[0]) : undefined;
    } catch (e) {
      LoggingService.logWarning(`could not read schema folders of ${getDBFolderPath()}, no schema is suggested`);
      return undefined;
    }
  }

  private async handleMessage(msg: any, context: ExtensionContext): Promise<void> {
    if (msg.command === "save") {
      await this.saveConfig(msg, context);
    } else if (msg.command === "testConnection") {
      await this.testConnection(msg, context);
    }
  }

  private async saveConfig(msg: any, context: ExtensionContext): Promise<void> {
    const prefix = getWorkspaceRootPath() + "|";

    context.workspaceState.update("dbFlux_mode", "dbFlux");
    context.workspaceState.update("dbFlux_CONN_MODE", msg.connMode);
    context.workspaceState.update("dbFlux_PROJECT", (msg.projectName ?? "").toLowerCase());

    if (msg.connMode === "REST") {
      context.workspaceState.update("dbFlux_PROJECT_MODE", "SINGLE");
      context.workspaceState.update("dbFlux_REST_SQL_URL",        msg.restSqlUrl ?? "");
      context.workspaceState.update("dbFlux_REST_OAUTH_TOKEN_URL", msg.restOauthTokenUrl ?? "");
      context.workspaceState.update("dbFlux_REST_WORKSPACE",      msg.restWorkspace ?? "");
      context.workspaceState.update("dbFlux_REST_APP_SCHEMA",     msg.restAppSchema ?? "");
      context.workspaceState.update("dbFlux_REST_APP_ID_MAP",     msg.restAppIdMap ?? "");
      if (msg.restOauthBasicB64 && msg.restOauthBasicB64 !== PWD_MASK) {
        await context.secrets.store(prefix + "dbFlux_REST_OAUTH_BASIC_B64", msg.restOauthBasicB64);
      }
      const rest = this.restSettingsOf(msg, context);
      context.workspaceState.update("dbFlux_REST_USES_OAUTH", rest.usesOauth);
      context.workspaceState.update("dbFlux_REST_ALLOW_HTTP", rest.allowHttp);
      context.workspaceState.update("dbFlux_REST_PROXY",      rest.proxy);
      if (rest.clientToken) {
        await context.secrets.store(prefix + "dbFlux_REST_CLIENT_TOKEN", rest.clientToken);
      }
    } else {
      context.workspaceState.update("dbFlux_PROJECT_MODE", msg.projectMode ?? "SINGLE");
      context.workspaceState.update("dbFlux_DB_TNS",       msg.dbTns ?? "");
      context.workspaceState.update("dbFlux_DB_APP_USER",  msg.dbAppUser ?? "");
      context.workspaceState.update("dbFlux_DB_ADMIN_USER", msg.dbAdminUser ?? "");
      context.workspaceState.update("dbFlux_WORKSPACE",    msg.workspace ?? "");
      context.workspaceState.update("dbFlux_APP_SCHEMA",   msg.appSchema ?? "");
      if (msg.projectMode === "MULTI") {
        context.workspaceState.update("dbFlux_DATA_SCHEMA",  msg.dataSchema ?? "");
        context.workspaceState.update("dbFlux_LOGIC_SCHEMA", msg.logicSchema ?? "");
      }
      if (msg.dbAppPwd && msg.dbAppPwd !== PWD_MASK) {
        await context.secrets.store(prefix + "dbFlux_DB_APP_PWD", msg.dbAppPwd);
      }
    }

    // masked or empty means the stored password is kept: the scripts need that one
    const dbAppPwd = msg.dbAppPwd && msg.dbAppPwd !== PWD_MASK ? msg.dbAppPwd : await context.secrets.get(prefix + "dbFlux_DB_APP_PWD");
    await this.offerProjectStructure({ ...msg, dbAppPwd });

    const applied = await refreshActiveProjectInfos(context);
    const sel = await window.showInformationMessage(applied ? "dbFlux: Configuration saved and applied." : "dbFlux: Configuration saved.", "Reload Window");
    if (sel) {
      commands.executeCommand("workbench.action.reloadWindow");
    }
  }

  // The REST settings the page sent; a field it did not send keeps its stored value.
  // The client token only when a new one was entered.
  private restSettingsOf(msg: any, context: ExtensionContext): { usesOauth: string, allowHttp: string, proxy: string, clientToken: string | undefined } {
    const stored = (key: string) => context.workspaceState.get<string>(key);
    const flag = (value: boolean) => value ? "TRUE" : "FALSE";
    const storedProxy = stored("dbFlux_REST_PROXY") ?? "";
    return {
      usesOauth:   flag(msg.restUsesOauth ?? restUsesOauth(stored("dbFlux_REST_USES_OAUTH"))),
      allowHttp:   flag(msg.restAllowHttp ?? restAllowsHttp(stored("dbFlux_REST_ALLOW_HTTP"))),
      proxy:       msg.restProxy === undefined ? storedProxy : unmaskProxyPassword(msg.restProxy.trim(), storedProxy),
      clientToken: msg.restClientToken === PWD_MASK ? undefined : (msg.restClientToken ?? "").trim() || undefined,
    };
  }

  /**
   * Pure configuration changes must not touch the file tree. Only if the project
   * folders do not exist yet (initialization), the user is offered to create them, with the scripts
   * that create the database users and the workspace. REST needs none: its schema and workspace exist.
   */
  private async offerProjectStructure(msg: any, rootPath: string = getWorkspaceRootPath()): Promise<void> {
    const projectName = (msg.projectName ?? "").toLowerCase();
    if (!rootPath || !projectName || hasProjectStructure(rootPath)) {
      return;
    }

    const restMode = msg.connMode === "REST";
    const typeByMode: Record<string, ProjectFolderType> = {
      SINGLE: "SingleSchema",
      MULTI: "MultiSchema",
      FLEX: "FlexSchema"
    };
    const projectType = typeByMode[msg.projectMode] ?? "SingleSchema";
    const lower = (value?: string) => (value ?? "").toLowerCase() || undefined;

    const scripts: ISetupScriptOptions = {
      projectType,
      dbAppUser: (msg.dbAppUser ?? "").trim(),
      dbAppPwd:  msg.dbAppPwd ?? "",
      schemas:   projectType === "MultiSchema"
        ? [["dataSchema", "_data"], ["logicSchema", "_logic"], ["appSchema", "_app"]].map(([field, suffix]) => lower(msg[field]) ?? projectName + suffix)
        : [],
      workspace: (msg.workspace ?? "").trim()
    };
    const problem = restMode ? undefined : setupScriptsProblem(scripts);
    const withScripts = "Create folders and setup scripts";

    const sel = await window.showInformationMessage(
      "dbFlux: The project folder structure does not exist yet. Create it now?"
        + (problem ? ` The scripts that create the users and the workspace can't be written: ${problem}. To get them, correct this and save again before you create the folders.` : ""),
      ...(restMode || problem ? [] : [withScripts]), "Create folders"
    );
    if (sel) {
      createProjectFolders(rootPath, {
        projectName,
        projectType,
        restMode,
        appSchema:   lower(restMode ? msg.restAppSchema : msg.appSchema),
        dataSchema:  lower(msg.dataSchema),
        logicSchema: lower(msg.logicSchema)
      });
      if (sel !== withScripts) {
        window.showInformationMessage(`dbFlux: Folder structure for '${projectName}' created.`);
        return;
      }

      const installFile = writeSetupScripts(scripts);
      window.showWarningMessage(
        `dbFlux: Folder structure and setup scripts for '${projectName}' created. ${installFile} runs all scripts as admin user. Attention: it drops existing users with the same names!`,
        "Open install.sql"
      ).then(open => {
        if (open) {
          window.showTextDocument(Uri.file(path.join(rootPath, installFile)));
        }
      });
    }
  }

  private async testConnection(msg: any, context: ExtensionContext): Promise<void> {
    const prefix = getWorkspaceRootPath() + "|";
    let oauthB64 = msg.restOauthBasicB64;
    if (!oauthB64 || oauthB64 === PWD_MASK) {
      oauthB64 = await context.secrets.get(prefix + "dbFlux_REST_OAUTH_BASIC_B64");
    }

    // the URLs of the page, exactly as saveConfig stores them
    const tempInfos = {
      restSqlUrl:        msg.restSqlUrl ?? "",
      restOauthTokenUrl: msg.restOauthTokenUrl ?? "",
      dbConnMode:        "REST",
      dbAppPwd:          environmentWins("REST_OAUTH_BASIC_B64", oauthB64),
    } as IProjectInfos;
    const rest = this.restSettingsOf(msg, context);
    applyRestSettings(tempInfos, { ...rest, clientToken: rest.clientToken ?? await context.secrets.get(prefix + "dbFlux_REST_CLIENT_TOKEN") });
    try {
      const info = await requireRestServer(tempInfos);
      const text = `REST API reachable — version: ${info.version ?? "unknown"}, api_level: ${info.apiLevel}`;
      LoggingService.logInfo(text);
      this.panel.webview.postMessage({ type: "connectionResult", success: true, message: text });
    } catch (err: any) {
      const text = `REST API check failed: ${err.message ?? err}`;
      LoggingService.logError(text, err);
      this.panel.webview.postMessage({ type: "connectionResult", success: false, message: text });
    }
  }

  dispose(): void {
    this.panel.dispose();
  }
}

// Initialize and Configure Project structure (dbFlux) open the panel. The command palette hides Configure
// in a dbFlow project, but keybindings and executeCommand bypass it: there it is refused.
export function registerConfigureProject(command: string, context: ExtensionContext) {
  return commands.registerCommand(command, () => {
    if (command === "dbFlux.configureProject"
        && refuseCommand(getDBFlowMode(context) === "dbFlow", "Configure Project structure (dbFlux)", "a dbFlow project")) {
      return;
    }
    DBFluxConfigPanel.createOrShow(context);
  });
}
