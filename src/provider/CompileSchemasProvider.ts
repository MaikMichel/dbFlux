 
import * as vscode from "vscode";
import * as path from "path";

import { AbstractBashTaskProvider, getProjectInfos, IBashInfos, refuseDoubleQuotePassword } from "./AbstractBashTaskProvider";
import { enableWarningsSetting } from "../helper/PlsqlWarnings";
import { ConfigurationManager } from "../helper/ConfigurationManager";
import { CompileTaskStore } from "../stores/CompileTaskStore";
import { getPassword } from "../helper/utilities";
import { compileSchemasRequest } from "../stores/TaskRunRequest";


interface CompileSchemaTaskDefinition extends vscode.TaskDefinition {
  name: string;
  runner: ISQLCompileInfos;
}

interface ISQLCompileInfos extends IBashInfos {
  connectionArray:    string[];
  connectionPasses:   string[];
  executableCli:      string;
  enableWarnings:     string;
  sqlWarningString:   string;
  sqlWarningExcList:  string;
  sqlCompileOption:   string;
}

export class CompileSchemasProvider extends AbstractBashTaskProvider implements vscode.TaskProvider {
  static dbFluxType: string = "dbFlux";

  provideTasks(): Thenable<vscode.Task[]> | undefined {
    const request = compileSchemasRequest.take();
    return request ? this.getCompileSchemaTask(request.compileOption) : Promise.resolve([]);
  }

  resolveTask(task: vscode.Task): vscode.Task | undefined {
    return task;
  }


  async getCompileSchemaTask(compileOption: string): Promise<vscode.Task[]> {
    const result: vscode.Task[] = [];

    result.push(this.createCompileSchemaTask(this.createCompileSchemaTaskDefinition("compileSchemas", await this.prepTestInfos(compileOption))));

    return Promise.resolve(result);
  }

  createCompileSchemaTaskDefinition(name: string, runner: ISQLCompileInfos): CompileSchemaTaskDefinition {
    return {
      type: CompileSchemasProvider.dbFluxType,
      name,
      runner,
    };
  }

  createCompileSchemaTask(definition: CompileSchemaTaskDefinition): vscode.Task {
    const _task = new vscode.Task(
      definition,
      vscode.TaskScope.Workspace,
      definition.name,
      CompileSchemasProvider.dbFluxType,
      new vscode.ShellExecution(definition.runner.runFile, definition.runner.connectionArray, {
        env: {
          DBFLOW_SQLCLI:     definition.runner.executableCli,
          DBFLOW_DBTNS:      definition.runner.connectionTns,
          DBFLOW_DBPASS:     definition.runner.connectionPass,
          DBFLOW_DBPASSES:   definition.runner.connectionPasses.join("°"),
          DBFLOW_COLOR_ON:          definition.runner.coloredOutput,
          DBFLOW_ENABLE_WARNINGS:   definition.runner.enableWarnings,
          DBFLOW_SQL_WARNING_STRING:  definition.runner.sqlWarningString?definition.runner.sqlWarningString:"NIX",
          DBFLOW_SQL_WARNING_EXCLUDE: definition.runner.sqlWarningExcList?definition.runner.sqlWarningExcList:"-1",
          DBFLOW_SQL_COMPILE_OPTION: definition.runner.sqlCompileOption==="Invalid"?"false":"true",
          DBFLOW_DB_FOLDER: ConfigurationManager.getDBFolderName(),
          ...this.getDBFlowVarEnv(),
          ...this.getRestEnv(definition.runner)
        }
      }),
      ["$dbflux-plsql-all"]
    );
    _task.presentationOptions.echo = false;
    _task.presentationOptions.focus = true;

    return _task;
  }

  async prepTestInfos(compileOption: string): Promise<ISQLCompileInfos> {
    const runner: ISQLCompileInfos = {} as ISQLCompileInfos;

    if (vscode.workspace.workspaceFolders) {
      const fileUri:vscode.Uri = vscode.workspace.workspaceFolders[0].uri;
      const apexUri:vscode.Uri = vscode.Uri.file(path.join(fileUri.fsPath, 'apex/f0000/install.sql'));

      if (apexUri !== undefined) {
        const projectInfos = await getProjectInfos(this.context);
        await this.setInitialCompileInfo(projectInfos.dbConnMode === "REST" ? "rest_compile_schema.sh" : "compile.sh", apexUri, runner);
        // the logons of compile.sh; rest_compile_schema.sh compiles the schema of the endpoint
        runner.connectionArray  = [];
        runner.connectionPasses = [];
        if (projectInfos.dbConnMode !== "REST" && CompileTaskStore.getInstance().selectedSchemas) {
          runner.connectionArray = CompileTaskStore.getInstance().selectedSchemas!.map((element) =>{
            return '"' + this.buildConnectionUser(projectInfos, element) + '"';
          });
          runner.connectionPasses = CompileTaskStore.getInstance().selectedSchemas!.map((element) =>{
            const connectionUser = this.buildConnectionUser(projectInfos, element);
            const password = getPassword(projectInfos, connectionUser, false, this.context);
            refuseDoubleQuotePassword(password, connectionUser);
            return '"' + password + '"';
          });
        };

        runner.executableCli      = ConfigurationManager.getCliToUseForCompilation();
        runner.sqlCompileOption   = compileOption;

        runner.enableWarnings     = enableWarningsSetting(projectInfos);
        if (ConfigurationManager.getShowWarningMessages()) {
          runner.sqlWarningString = 'WARNING';
          runner.sqlWarningExcList = ConfigurationManager.getWarningsToExclude().join(", ");
        }

      }
    }

    return runner;
  }

}
