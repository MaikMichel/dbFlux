import { chmodSync, existsSync } from "fs";

import * as path from "path";
import { commands, ExtensionContext, ShellExecution, Task, TaskDefinition, TaskProvider, TaskScope} from "vscode";
import { createDBFlowRequest } from "../stores/TaskRunRequest";
import { getWorkspaceRootPath } from "../helper/utilities";
import { DBFlowConfigPanel } from "../ui/DBFlowConfigPanel";
import { AbstractBashTaskProvider, getDBFlowMode, getProjectInfos, IBashInfos, IProjectInfos } from "./AbstractBashTaskProvider";
import { refuseCommand } from "../helper/ModeGuard";



export interface State {
  title:      string;
  step:       number;
  totalSteps: number;

  connMode:            string;           // SQLNET | REST
  projectName:         string;           // project_name
  projectType:         string;           // project_mode

  dbConnection:        string;           // db_tns
  dbAdminUser:         string;           // db_admin_user
  dbAdminPwd:          string;           // db_admin_pwd

  dbAppUser:           string;           // db_app_user
  dbAppPwd:            string;           // db_app_pwd

  buildBranch:         string;           // build_branch
  createChangelogs:    string;           // create_changelogs
  changeLogSchema:     string;           // chl_schema
  depotPath:           string;           // depot_path
  stageBranch:         string;           // stageBranch
  sqlcli:              string;           // sqlcli
  includeDefaultTools: string;           // with_tools

  defaultApps:         string;           // 100,200
  defaulsModules:      string;           // api,test

  logtopath:           string;           // log to path
  clearSchemaOnInit:   string;           // CLEAR_SCHEMA_ON_INIT (YES | NO)
  envOnly:             string;           // YES | NO
  applyOnly:           string;           // YES | NO

  restWorkspace:       string;           // REST_WORKSPACE
  restAppSchema:       string;           // REST_APP_SCHEMA
  restUrlPrefix:       string;           // base URL, see helper/RestUrls.ts
  restOrdsAlias:       string;           // ORDS alias of the app schema in both URLs, see helper/RestUrls.ts
  restSqlUrl:          string;           // REST_SQL_URL
  restOauthTokenUrl:   string;           // REST_OAUTH_TOKEN_URL
  restAppIdMap:        string;           // REST_APP_ID_MAP
  restOauthBasicB64:   string;           // REST_OAUTH_BASIC_B64
  restUsesOauth:       string;           // REST_USES_OAUTH (TRUE | FALSE)
  restClientToken:     string;           // REST_CLIENT_TOKEN, only a newly entered one
  restAllowHttp:       string;           // REST_ALLOW_HTTP (TRUE | FALSE), only in apply.env, setup.sh keeps it
  restProxy:           string;           // REST_PROXY as an expression (see helper/EnvFile.ts), only in apply.env, setup.sh keeps it

}

interface GenerateDBFlowTaskDefinition extends TaskDefinition {
  name: string;
  runner: IBashInfos;
  state: State;
}

export class GenerateDBFlowProjectProvider extends AbstractBashTaskProvider implements TaskProvider {
  static dbFluxType: string = "dbFlux";

  async provideTasks(): Promise<Task[] | undefined> {
    const request = createDBFlowRequest.take();
    return request ? await this.getGenerateTask(request.state) : [];
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }


  async getGenerateTask(state: State): Promise<Task[]> {
    const runTask: IBashInfos = await this.prepExportInfos();
    return [this.createCreateTask(this.createCreateDBFlowTaskDefinition("createDBFlow", runTask, state))];
  }

  createCreateDBFlowTaskDefinition(name: string, runner: IBashInfos, state: State): GenerateDBFlowTaskDefinition {
    return {
      type: GenerateDBFlowProjectProvider.dbFluxType,
      name,
      runner,
      state
    };
  }

  createCreateTask(definition: GenerateDBFlowTaskDefinition): Task {

    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      GenerateDBFlowProjectProvider.dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          "wiz_conn_mode":             definition.state.connMode || "SQLNET",
          "wiz_project_name":          definition.state.projectName,
          "wiz_project_mode":          definition.state.projectType?.charAt(0) || "S",
          "wiz_build_branch":          definition.state.buildBranch || "",
          "wiz_create_changelogs":     definition.state.createChangelogs?.charAt(0) || "N",
          "wiz_chl_schema":            definition.state.changeLogSchema || "",
          "wiz_db_tns":                definition.state.dbConnection || "",
          "wiz_db_admin_user":         definition.state.dbAdminUser || "",
          "wiz_db_admin_pwd":          definition.state.dbAdminPwd || "",
          "wiz_db_app_user":           definition.state.dbAppUser || "",
          "wiz_db_app_pwd":            definition.state.dbAppPwd || "",
          "wiz_depot_path":            definition.state.depotPath,
          "wiz_stage":                 definition.state.stageBranch,
          "wiz_sqlcli":                definition.state.sqlcli,
          "wiz_with_tools":            definition.state.includeDefaultTools?.charAt(0) || "N",
          "wiz_apex_ids":              definition.state.defaultApps || "",
          "wiz_rest_modules":          definition.state.defaulsModules || "",
          "wiz_logpath":               definition.state.logtopath,
          "wiz_rest_workspace":        definition.state.restWorkspace || "",
          "wiz_rest_app_schema":       definition.state.restAppSchema || "",
          "wiz_rest_url_prefix":       definition.state.restUrlPrefix || "",
          "wiz_rest_sql_url":          definition.state.restSqlUrl || "",
          "wiz_rest_oauth_token_url":  definition.state.restOauthTokenUrl || "",
          "wiz_rest_app_id_map":       definition.state.restAppIdMap || "",
          // dbFlow's setup.sh reads the map as wiz_app_id_map since it applies to SQLNET too; older versions read wiz_rest_app_id_map
          "wiz_app_id_map":            definition.state.restAppIdMap || "",
          "wiz_rest_oauth_basic_b64":  definition.state.restOauthBasicB64 || "",
          "wiz_rest_uses_oauth":       definition.state.restUsesOauth || "TRUE",
          // empty: setup.sh keeps the token of the existing apply.env
          "wiz_rest_client_token":     definition.state.restClientToken || "",
          "wiz_clear_schema_on_init":  definition.state.clearSchemaOnInit || "NO",
          "env_only":                  definition.state.envOnly || "NO"
        },
      })

    );
    _task.presentationOptions.echo = false;


    return _task;
  }

  async prepExportInfos(): Promise<IBashInfos> {
    const runnerInfo: IBashInfos = {} as IBashInfos;

    const projectInfos: IProjectInfos = await getProjectInfos(this.context);

    runnerInfo.runFile  = path.resolve(__dirname, "..", "..", "dist", "shell", "create_dbflow.sh").split(path.sep).join(path.posix.sep);
    if (existsSync(runnerInfo.runFile)) {
      chmodSync(runnerInfo.runFile, 0o755);
    }

    runnerInfo.cwd      = path.dirname(getWorkspaceRootPath());
    runnerInfo.projectInfos   = projectInfos;

    return runnerInfo;
  }

}



export function registerCreateDBFlowProject(command: string, context: ExtensionContext) {
  return commands.registerCommand(command, async () => {
    // the command palette hides Configure in a dbFlux project, but keybindings and executeCommand bypass it
    if (command === "dbFlux.configure.dbFlow.Project"
        && refuseCommand(getDBFlowMode(context) === "dbFlux", "Configure Project structure (dbFlow)", "a dbFlux project")) {
      return;
    }
    DBFlowConfigPanel.createOrShow(context, async (state: State) => {
      await createDBFlowRequest.run({ state });
    });
  });
}
