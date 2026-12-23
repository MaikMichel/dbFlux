
import * as path from "path";

import { AbstractBashTaskProvider, getProjectInfos, IBashInfos, IProjectInfos } from "./AbstractBashTaskProvider";
import { assertRestApiLevel } from "../helper/RestApiUtils";
import { commands, ExtensionContext, ShellExecution, Task, TaskDefinition, TaskProvider, TaskScope, Uri, window, workspace } from "vscode";
import { exportCurrentStaticFileRequest, exportStaticFilesRequest } from "../stores/TaskRunRequest";
import { setAppPassword } from "../stores/CompileTaskStore";
import { ConfigurationManager } from "../helper/ConfigurationManager";
import { getActiveFileUri, getRelativePartsFromFile, getWorkingFile, getWorkspaceRootPath, ltrim, matchRuleShort } from "../helper/utilities";
import { existsSync } from "fs";
import { ExportTaskStore } from "../stores/ExportTaskStore";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const which = require('which');

interface ExportTaskDefinition extends TaskDefinition {
  name: string;
  runner: ISQLExportInfos;
}

interface ISQLExportInfos extends IBashInfos {
  exportAppID:        string | undefined;
  exportAppPath:      string | undefined;
  exportFileName:     string | undefined;
  executableCli:      string;
}

export class ExportStaticFilesProvider extends AbstractBashTaskProvider implements TaskProvider {
  static dbFluxType: string = "dbFlux";

  provideTasks(): Thenable<Task[]> | undefined {
    const request = exportStaticFilesRequest.take();
    return request ? this.getExportStaticFilesTask(request.appFolder) : Promise.resolve([]);
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }


  async getExportStaticFilesTask(appFolder: string): Promise<Task[]> {
    const runTask: ISQLExportInfos = await this.prepExportInfos(appFolder);
    return [this.createExpTask(this.createExpTaskDefinition("exportStaticFiles", runTask))];
  }

  createExpTaskDefinition(name: string, runner: ISQLExportInfos): ExportTaskDefinition {
    return {
      type: ExportStaticFilesProvider.dbFluxType,
      name,
      runner,
    };
  }

  createExpTask(definition: ExportTaskDefinition): Task {
    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      ExportStaticFilesProvider
    .dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          DBFLOW_SQLCLI:     definition.runner.executableCli,
          DBFLOW_DBTNS:      definition.runner.connectionTns,
          DBFLOW_DBUSER:     definition.runner.connectionUser,
          DBFLOW_DBPASS:     definition.runner.connectionPass,
          DBFLOW_EXP_APP_ID: definition.runner.exportAppID!,
          DBFLOW_EXP_PATH:   definition.runner.exportAppPath!,
          ...this.getRestEnv(definition.runner)
        },
      })

    );
    _task.presentationOptions.echo = false;

    return _task;
  }

  async prepExportInfos(appFolder:string|undefined): Promise<ISQLExportInfos> {
    const runner: ISQLExportInfos = {} as ISQLExportInfos;

    if (workspace.workspaceFolders && appFolder) {
      const fileUri:Uri = workspace.workspaceFolders[0].uri;
      const apexUri:Uri = Uri.file(path.join(fileUri.fsPath, appFolder + '/install.sql'));

      runner.exportAppPath  = appFolder.replace("apex/", "static/") + "/src";
      runner.exportAppID    = appFolder.split("/").pop()?.replace("f", "");
      runner.executableCli  = ConfigurationManager.getCliToUseForCompilation();

      if (apexUri !== undefined) {
        const projectInfos = await getProjectInfos(this.context);
        await this.setInitialCompileInfo(projectInfos.dbConnMode === "REST" ? "rest_export_static_files.sh" : "export_static_files.sh", apexUri, runner);
      }
    } else {
      throw new Error("Error workspace.workspaceFolders or schemaName undefined");
    }

    return runner;
  }

}


export function registerExportStaticFilesCommand(projectInfos: IProjectInfos) {
  return commands.registerCommand("dbFlux.exportStaticFiles", async () => {

    if (projectInfos.isValid) {
      if (await setAppPassword(projectInfos)) {
        if (projectInfos.dbConnMode === "REST" && !(await assertRestApiLevel(projectInfos, "Export Static Files"))) {
          return;
        }

        const cliCheck: Promise<unknown> = projectInfos.dbConnMode === "REST"
          ? Promise.resolve()
          : which(ConfigurationManager.getCliToUseForCompilation());

        cliCheck.then(async () => {
          const appFolder = await ExportTaskStore.getInstance().getAppID(projectInfos, false);

          if (appFolder !== undefined) {
            await exportStaticFilesRequest.run({ appFolder });
          } else {
            window.setStatusBarMessage('dbFlux: No Application found or selected', 2000);
          }

        }).catch(() => {
          window.showErrorMessage(`dbFlux: No executable "${ConfigurationManager.getCliToUseForCompilation()}" found on path!`);
        });
      }

    }


  });
};


export class ExportCurrentStaticFileProvider extends AbstractBashTaskProvider implements TaskProvider {
  static dbFluxType: string = "dbFlux";

  provideTasks(): Thenable<Task[]> | undefined {
    return exportCurrentStaticFileRequest.take() ? this.getExportObjectTask() : Promise.resolve([]);
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }


  async getExportObjectTask(): Promise<Task[]> {
    const result: Task[] = [];
    const runTask: ISQLExportInfos = await this.prepExportInfos();

    result.push(this.createExpTask(this.createExpTaskDefinition("exportCurrentStaticFile", runTask)));


    return Promise.resolve(result);
  }

  createExpTaskDefinition(name: string, runner: ISQLExportInfos): ExportTaskDefinition {
    return {
      type: ExportCurrentStaticFileProvider.dbFluxType,
      name,
      runner,
    };
  }

  createExpTask(definition: ExportTaskDefinition): Task {
    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      ExportCurrentStaticFileProvider.dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          DBFLOW_SQLCLI:      definition.runner.executableCli,
          DBFLOW_DBTNS:       definition.runner.connectionTns,
          DBFLOW_DBUSER:      definition.runner.connectionUser,
          DBFLOW_DBPASS:      definition.runner.connectionPass,
          DBFLOW_EXP_APP_ID:  definition.runner.exportAppID!,
          DBFLOW_EXP_PATH:    definition.runner.exportAppPath!,
          DBFLOW_EXP_FNAME:   definition.runner.exportFileName!,
          ...this.getRestEnv(definition.runner)
        },
      })

    );
    _task.presentationOptions.echo = false;

    return _task;
  }

  async prepExportInfos(): Promise<ISQLExportInfos> {
    const runner: ISQLExportInfos = {} as ISQLExportInfos;

    if (workspace.workspaceFolders) {
      const connectionUri = await getActiveFileUri(this.context);
      const activeFilePath          = connectionUri?.path;

      if (activeFilePath && fileExists(activeFilePath)) {
        const parts:string[] = getRelativePartsFromFile(activeFilePath);
        if (parts[0] === "static") {



          runner.executableCli          = ConfigurationManager.getCliToUseForCompilation();
          runner.exportFileName         = workspace.asRelativePath(connectionUri);

          runner.exportAppPath  = runner.exportFileName.substring(0, runner.exportFileName.indexOf('/src/') + 4);
          runner.exportFileName = runner.exportFileName.replace(runner.exportAppPath+"/", "");

          runner.exportAppID    = runner.exportAppPath.replace("/src", "").split("/").pop()?.replace("f", "");

        }
        const projectInfos = await getProjectInfos(this.context);
        await this.setInitialCompileInfo(projectInfos.dbConnMode === "REST" ? "rest_export_static_files.sh" : "export_static_files.sh", connectionUri!, runner);

      }


    } else {
      throw new Error("Error workspace.workspaceFolders or schemaName undefined");
    }

    return runner;
  }

}


export function registerExportCurrentStaticFileCommand(projectInfos: IProjectInfos, context: ExtensionContext) {
  return commands.registerCommand("dbFlux.exportCurrentStaticFile", async () => {
    // check what file has to build
    const fileName = await getWorkingFile(context);
    const relativeFileName = fileName.replace(getWorkspaceRootPath() + "/", "");


    const insideStatic = matchRuleShort(relativeFileName, 'static/*/src/*');

    if (insideStatic) {
      if (projectInfos.isValid) {
        if (await setAppPassword(projectInfos)) {

          if (projectInfos.dbConnMode === "REST" && !(await assertRestApiLevel(projectInfos, "Export Current Static File"))) {
            return;
          }

          const cliCheck: Promise<unknown> = projectInfos.dbConnMode === "REST"
            ? Promise.resolve()
            : which(ConfigurationManager.getCliToUseForCompilation());

          cliCheck.then(async () => {
            await exportCurrentStaticFileRequest.run({});
          }).catch(() => {
            window.showErrorMessage('dbFlux: No executable "sql" found on path!');
          });
        }
      }
    } else {
      window.showErrorMessage('dbFlux: Not a static src file selected!');
    }

  });
};

function fileExists(activeFilePath: string):boolean {
 const ret = existsSync(path.format(path.parse(activeFilePath))) || existsSync(path.format(path.parse(ltrim(activeFilePath, '/'))));
 return ret;
}
