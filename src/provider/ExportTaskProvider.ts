
import * as path from "path";

import { getAllFoldersButNotTheLastFolder, getLastFolderFromFolderPath } from "../helper/utilities";
import { ExportTaskStore } from "../stores/ExportTaskStore";
import { AbstractBashTaskProvider, getProjectInfos, IBashInfos, IProjectInfos } from "./AbstractBashTaskProvider";
import { assertRestApiLevel } from "../helper/RestApiUtils";
import { commands, ExtensionContext, ShellExecution, Task, TaskDefinition, TaskProvider, TaskScope, Uri, window, workspace } from "vscode";
import { exportAPEXPluginRequest, exportAPEXRequest } from "../stores/TaskRunRequest";
import { setAppPassword } from "../stores/CompileTaskStore";
import { ConfigurationManager } from "../helper/ConfigurationManager";
import { LoggingService } from "../helper/LoggingService";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const which = require('which');

interface ExportTaskDefinition extends TaskDefinition {
  name: string;
  runner: ISQLExportInfos;
}

interface ISQLExportInfos extends IBashInfos {
  appID: string | undefined;
}

interface ISQLExportPlugingInfos extends ISQLExportInfos {
  pluginID: string | undefined;
}

interface ExportPluginTaskDefinition extends TaskDefinition {
  name: string;
  runner: ISQLExportPlugingInfos;
}

export class ExportTaskProvider extends AbstractBashTaskProvider implements TaskProvider {
  static dbFluxType: string = "dbFlux";

  provideTasks(): Thenable<Task[]> | undefined {
    const request = exportAPEXRequest.take();
    return request ? this.getExpTasks(request.appFolder) : Promise.resolve([]);
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }


  async getExpTasks(appFolder: string): Promise<Task[]> {
    const runTask: ISQLExportInfos = await this.prepExportInfos(appFolder);
    return [this.createExpTask(this.createExpTaskDefinition("exportAPEX", runTask))];
  }

  createExpTaskDefinition(name: string, runner: ISQLExportInfos): ExportTaskDefinition {
    return {
      type: ExportTaskProvider.dbFluxType,
      name,
      runner,
    };
  }

  createExpTask(definition: ExportTaskDefinition): Task {
    // appID aus pfad holen
    const appFolder = getLastFolderFromFolderPath(definition.runner.appID);
    const appID = appFolder?appFolder.substring(1):"";
    const folder = getAllFoldersButNotTheLastFolder(definition.runner.appID);

    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      ExportTaskProvider.dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          DBFLOW_DBTNS:     definition.runner.connectionTns,
          DBFLOW_DBUSER:    definition.runner.connectionUser,
          DBFLOW_DBPASS:    definition.runner.connectionPass,
          DBFLOW_APPID:     appID.length>0?appID:appFolder==="*"?"*":"NULL",
          DBFLOW_APPFOLDER: folder?folder:"NULL",
          DBFLOW_MODE:      definition.runner.projectInfos.projectMode+"",
          DBFLOW_EXPORT_OPTION: ConfigurationManager.getAppExportOptions() + "",
          ...this.getRestEnv(definition.runner)
        },
      })

    );
    _task.presentationOptions.echo = false;


    return _task;
  }

  async prepExportInfos(appFolder:string|undefined): Promise<ISQLExportInfos> {
    const runner: ISQLExportInfos = {} as ISQLExportInfos;

    if (workspace.workspaceFolders) {
      const fileUri:Uri = workspace.workspaceFolders[0].uri;
      const apexUri:Uri = Uri.file(path.join(fileUri.fsPath, appFolder + '/install.sql'));

      runner.appID = appFolder;

      if (apexUri !== undefined) {
        const projectInfos = await getProjectInfos(this.context);
        await this.setInitialCompileInfo(projectInfos.dbConnMode === "REST" ? "rest_export_app.sh" : "export_app.sh", apexUri, runner);
      }
    }

    return runner;
  }

}


export class ExportTaskPluginProvider extends AbstractBashTaskProvider implements TaskProvider {
  static dbFluxType: string = "dbFlux";

  provideTasks(): Thenable<Task[]> | undefined {
    const request = exportAPEXPluginRequest.take();
    return request ? this.getExpTasks(request.pluginFolder) : Promise.resolve([]);
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }


  async getExpTasks(pluginFolder: string): Promise<Task[]> {
    const runTask: ISQLExportPlugingInfos = await this.prepExportInfos(pluginFolder);
    return [this.createExpTask(this.createExpTaskDefinition("exportAPEXPlugin", runTask))];
  }

  createExpTaskDefinition(name: string, runner: ISQLExportPlugingInfos): ExportPluginTaskDefinition {
    return {
      type: ExportTaskPluginProvider.dbFluxType,
      name,
      runner,
    };
  }

  createExpTask(definition: ExportPluginTaskDefinition): Task {
    const plugFolder = definition.runner.pluginID!;
    const pathItems = plugFolder?.split('/');
    const plugAppID = pathItems[pathItems?.length-2];
    const plugID = pathItems[pathItems?.length-1];

    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      ExportTaskPluginProvider.dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          DBFLOW_DBTNS:     definition.runner.connectionTns,
          DBFLOW_DBUSER:    definition.runner.connectionUser,
          DBFLOW_DBPASS:    definition.runner.connectionPass,
          DBFLOW_APPID:     plugAppID,
          DBFLOW_PLGFOLDER: plugFolder,
          DBFLOW_PLGID:     plugID,
          DBFLOW_MODE:      definition.runner.projectInfos.projectMode+"",
          DBFLOW_EXPORT_OPTION: ConfigurationManager.getAppExportOptions() + "",
          ...this.getRestEnv(definition.runner)
        },
      })

    );
    _task.presentationOptions.echo = false;

    return _task;
  }

  async prepExportInfos(pluginFolder:string|undefined): Promise<ISQLExportPlugingInfos> {
    const runner: ISQLExportPlugingInfos = {} as ISQLExportPlugingInfos;

    if (workspace.workspaceFolders) {
      const fileUri:Uri = workspace.workspaceFolders[0].uri;
      const apexUri:Uri = Uri.file(path.join(fileUri.fsPath, pluginFolder + '/install.sql'));

      runner.pluginID = pluginFolder;

      if (apexUri !== undefined) {
        const projectInfos = await getProjectInfos(this.context);
        await this.setInitialCompileInfo(projectInfos.dbConnMode === "REST" ? "rest_export_plug.sh" : "export_plug.sh", apexUri, runner);
      }
    }

    return runner;
  }

}



export function registerExportAPEXCommand(projectInfos: IProjectInfos, context: ExtensionContext) {
  return commands.registerCommand("dbFlux.exportAPEX", async () => {

    if (projectInfos.isValid) {

      if (projectInfos.dbConnMode === "REST" && !(await assertRestApiLevel(projectInfos, "Export APEX Application"))) {
        return;
      }

      const cliCheck: Promise<unknown> = projectInfos.dbConnMode === "REST" ? Promise.resolve() : which('sql');
      cliCheck.then(async () => {
        const hasDbPasses = projectInfos.dbPasses && Object.keys(projectInfos.dbPasses).length > 0;
        const showWildCard = (!projectInfos.isFlexMode || !(hasDbPasses));

        const appFolder = await ExportTaskStore.getInstance().getAppID(projectInfos, showWildCard);

        if (appFolder !== undefined) {
          if (await setAppPassword(projectInfos, context, appFolder)) {
            await exportAPEXRequest.run({ appFolder });
          }
        } else {
          window.setStatusBarMessage('dbFlux: No Application found or selected', 2000);
        }
      }).catch(() => {
        window.showErrorMessage('dbFlux: No executable "sql" found on path!');
      });
    }
  });
};

export function registerExportAPEXPluginCommand(projectInfos: IProjectInfos, context: ExtensionContext) {
  return commands.registerCommand("dbFlux.exportAPEX.plugin", async () => {

    if (projectInfos.isValid) {

      if (projectInfos.dbConnMode === "REST" && !(await assertRestApiLevel(projectInfos, "Export APEX Plugin"))) {
        return;
      }

      const cliCheck: Promise<unknown> = projectInfos.dbConnMode === "REST" ? Promise.resolve() : which('sql');
      cliCheck.then(async () => {
        try {

          const pluginFolder = await ExportTaskStore.getInstance().getAppPlugID(projectInfos, false);

          if (pluginFolder !== undefined) {

            if (await setAppPassword(projectInfos, context, pluginFolder)) {
              await exportAPEXPluginRequest.run({ pluginFolder });
            }
          } else {
            window.setStatusBarMessage('dbFlux: No Plugin found or selected', 2000);
          }
        } catch (err) {
          LoggingService.logError(err+"", err);
          window.showErrorMessage(err+"");
        }
      }).catch(() => {
        window.showErrorMessage('dbFlux: No executable "sql" found on path!');
      });
    }

  });
};
