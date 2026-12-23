import * as fs from "fs";
import { chmodSync, existsSync } from "fs";
import * as Handlebars from "handlebars";
import * as path from "path";
import { commands, ShellExecution, Task, TaskDefinition, TaskProvider, TaskScope, window } from "vscode";
import { convertToDBFlowRequest } from "../stores/TaskRunRequest";
import { ConfigurationManager} from "../helper/ConfigurationManager";
import { encodedPasswordAssignmentValue } from "../helper/EnvFile";
import { getWorkspaceRootPath } from "../helper/utilities";
import { AbstractBashTaskProvider, getProjectInfos, IBashInfos, IProjectInfos } from "./AbstractBashTaskProvider";
import { refuseInRestMode } from "../helper/RestModeGuard";



interface ConvertTaskDefinition extends TaskDefinition {
  name: string;
  runner: IBashInfos;
}


export class ConvertToDBFlowProvider extends AbstractBashTaskProvider implements TaskProvider {
  static dbFluxType: string = "dbFlux";

  provideTasks(): Thenable<Task[]> | undefined {
    return convertToDBFlowRequest.take() ? this.getExpTasks() : Promise.resolve([]);
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }


  async getExpTasks(): Promise<Task[]> {
    const result: Task[] = [];

    const runTask: IBashInfos = await this.prepExportInfos();
    result.push(this.createConverTask(this.createConverTaskDefinition("convert2dbFlow", runTask)));

    return Promise.resolve(result);
  }

  createConverTaskDefinition(name: string, runner: IBashInfos): ConvertTaskDefinition {
    return {
      type: ConvertToDBFlowProvider.dbFluxType,
      name,
      runner
    };
  }

  createConverTask(definition: ConvertTaskDefinition): Task {

    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      ConvertToDBFlowProvider.dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          DBFLOW_DBTNS:     definition.runner.connectionTns,
          DBFLOW_DBUSER:    definition.runner.connectionUser,
          DBFLOW_DBPASS:    definition.runner.connectionPass,
        },
      })

    );
    _task.presentationOptions.echo = false;


    return _task;
  }

  async prepExportInfos(): Promise<IBashInfos> {
    const runnerInfo: IBashInfos = {} as IBashInfos;

    const projectInfos: IProjectInfos = await getProjectInfos(this.context);

    runnerInfo.runFile  = path.resolve(__dirname, "..", "..", "dist", "shell", "gen_dbflow.sh").split(path.sep).join(path.posix.sep);
    if (existsSync(runnerInfo.runFile)) {
      chmodSync(runnerInfo.runFile, 0o755);
    }

    runnerInfo.cwd      = path.dirname(getWorkspaceRootPath());
    runnerInfo.projectInfos   = projectInfos;

    return runnerInfo;
  }

}



export function registerConvert2dbFLow(projectInfos: IProjectInfos, command: string) {
  return commands.registerCommand(command, async () => {
    // the dbFlow templates have no REST keys, the result would be a SQLNET project with the API key as password
    if (refuseInRestMode(projectInfos, "Convert Project to dbFlow")) {
      return;
    }
    const ws = getWorkspaceRootPath();
    // a dbFlow project (build.env, see getDBFlowMode) would lose its build.env and apply.env;
    // the enablement "isDBFluxMode" hides the command, but keybindings and executeCommand bypass it
    if (existsSync(path.join(ws, "build.env"))) {
      window.showWarningMessage("dbFlux: Convert Project to dbFlow is not available in a dbFlow project.");
      return;
    }

    // write dbFlow build file
    const buildTemplate = Handlebars.compile(fs.readFileSync(path.resolve(__dirname, "..", "..", "dist", "templates", "build.tmpl.env").split(path.sep).join('/'), "utf8"));
    // the defaults of dbFlow's setup.sh for what a dbFlux project does not know
    const dbFlowDefaults = { buildBranch: "build", depotPath: "_depot", stageBranch: "develop" };
    const buildContent = { ...dbFlowDefaults, ...projectInfos };
    const buildFile = path.join(ws, "build.env");
    const removeLines = (data: string, lines:string[] = []) => {
      return data
          .split('\n')
          .filter((val) => !lines.includes(val))
          .join('\n');
    };
    fs.writeFileSync(buildFile, removeLines(buildTemplate(buildContent), ["LOGIC_SCHEMA=", "DATA_SCHEMA="]));

    // write dbFlow apply file
    const applyTemplate = Handlebars.compile(fs.readFileSync(path.resolve(__dirname, "..", "..", "dist", "templates", "apply.tmpl.env").split(path.sep).join('/'), "utf8"));
    // the password is written like dbFlow's setup.sh: "!<base64>", byte-compatible with encode_pwd
    const applyContent = {
      ...dbFlowDefaults,
      ...projectInfos,
      sqlCLI: ConfigurationManager.getCliToUseForCompilation(),
      dbAppPwdValue: projectInfos.dbAppPwd ? encodedPasswordAssignmentValue(projectInfos.dbAppPwd) : "",
    };
    const applyFile = path.join(ws, "apply.env");
    fs.writeFileSync(applyFile, applyTemplate(applyContent));

    // initialize dbFlow as submodule
    await convertToDBFlowRequest.run({});


  });
}