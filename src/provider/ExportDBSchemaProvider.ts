
import * as path from "path";

import { AbstractBashTaskProvider, getDBFlowMode, getProjectInfos, IBashInfos, IProjectInfos } from "./AbstractBashTaskProvider";
import { assertRestApiLevel } from "../helper/RestApiUtils";
import { commands, ExtensionContext, ShellExecution, Task, TaskDefinition, TaskProvider, TaskScope, Uri, window, workspace } from "vscode";
import { CompileTaskStore, setAppPassword } from "../stores/CompileTaskStore";
import { exportObjectRequest, exportSchemaRequest, IExportSchemaRunRequest } from "../stores/TaskRunRequest";
import { ConfigurationManager } from "../helper/ConfigurationManager";
import { getActiveFileUri, getObjectNameFromFile, getObjectTypePathFromFile, getRelativePartsFromFile, getSchemaFromFile, getWorkingFile, getWorkspaceRootPath, ltrim, matchRuleShort } from "../helper/utilities";
import { existsSync } from "fs";
import { exportObjectWizard, exportSchemaWizard, ExportSchemaWizardState } from "../wizards/ExportSchemaWizard";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const which = require('which');

interface ExportTaskDefinition extends TaskDefinition {
  name: string;
  runner: ISQLExportInfos;
}

interface ISQLExportInfos extends IBashInfos {
  schemaNameNew: string | undefined;
  schemaName: string | undefined;
  exportFolder: string | undefined;
  exportFileName: string | undefined;
  executableCli:      string;
}

export class ExportDBSchemaProvider extends AbstractBashTaskProvider implements TaskProvider {
  static dbFluxType: string = "dbFlux";

  provideTasks(): Thenable<Task[]> | undefined {
    const request = exportSchemaRequest.take();
    return request ? this.getExportSchemaTask(request) : Promise.resolve([]);
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }


  async getExportSchemaTask(request: IExportSchemaRunRequest): Promise<Task[]> {
    const runTask: ISQLExportInfos = await this.prepExportInfos(request.schemaName, request.schemaNameNew);
    return [this.createExpTask(this.createExpTaskDefinition("exportSchema", runTask))];
  }

  createExpTaskDefinition(name: string, runner: ISQLExportInfos): ExportTaskDefinition {
    return {
      type: ExportDBSchemaProvider.dbFluxType,
      name,
      runner,
    };
  }

  createExpTask(definition: ExportTaskDefinition): Task {
    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      ExportDBSchemaProvider.dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          DBFLOW_SQLCLI:     definition.runner.executableCli,
          DBFLOW_DBTNS:      definition.runner.connectionTns,
          DBFLOW_DBUSER:     definition.runner.connectionUser,
          DBFLOW_DBPASS:     definition.runner.connectionPass,
          DBFLOW_SCHEMA:     definition.runner.schemaName!,
          DBFLOW_SCHEMA_NEW: definition.runner.schemaNameNew!,
          DBFLOW_EXP_GRANTS_W_OBJ:  ConfigurationManager.getGrantsOfViewsAndSourcesAtObject(),
          ...this.getRestEnv(definition.runner)
        },
      })

    );
    _task.presentationOptions.echo = false;

    return _task;
  }

  async prepExportInfos(schemaName:string|undefined, schemaNameNew:string|undefined): Promise<ISQLExportInfos> {
    const runner: ISQLExportInfos = {} as ISQLExportInfos;

    if (workspace.workspaceFolders && schemaName !== undefined) {
      const connectionUri = Uri.file(path.join(workspace.workspaceFolders[0].uri.path, ConfigurationManager.getDBFolderName(), schemaName, "tables", "egal.sql"));
      runner.schemaName = schemaName;
      runner.schemaNameNew = schemaNameNew;
      runner.executableCli      = ConfigurationManager.getCliToUseForCompilation();

      // if (schemaName !== undefined) {
        CompileTaskStore.getInstance().selectedSchemas = [schemaName];
        const projectInfos = await getProjectInfos(this.context);
        await this.setInitialCompileInfo(projectInfos.dbConnMode === "REST" ? "rest_export_schema.sh" : "export_schema.sh", connectionUri, runner);
      // }
    } else {
      throw new Error("Missing required workspace folders or schema name");
    }

    return runner;
  }

}


export function registerExportDBSchemaCommand(projectInfos: IProjectInfos) {
  return commands.registerCommand("dbFlux.exportSchema", async () => {

    if (projectInfos.isValid) {
      if (await setAppPassword(projectInfos)) {
        if (projectInfos.dbConnMode === "REST" && !(await assertRestApiLevel(projectInfos, "Export Schema"))) {
          return;
        }

        const cliCheck: Promise<unknown> = projectInfos.dbConnMode === "REST"
          ? Promise.resolve()
          : which(ConfigurationManager.getCliToUseForCompilation());

        cliCheck.then(async () => {
          const state:ExportSchemaWizardState = await exportSchemaWizard();

          await exportSchemaRequest.run({ schemaName: state.schemaName.label, schemaNameNew: state.newSchemaName });

        }).catch(() => {
          window.showErrorMessage('dbFlux: No executable "sql" found on path!');
        });
      }
    }
  });
};

export class ExportDBObjectProvider extends AbstractBashTaskProvider implements TaskProvider {
  static dbFluxType: string = "dbFlux";

  provideTasks(): Thenable<Task[]> | undefined {
    const request = exportObjectRequest.take();
    return request ? this.getExportObjectTask(request) : Promise.resolve([]);
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }


  async getExportObjectTask(request: IExportSchemaRunRequest): Promise<Task[]> {
    const runTask: ISQLExportInfos = await this.prepExportInfos(request.schemaName, request.schemaNameNew);
    return [this.createExpTask(this.createExpTaskDefinition("exportObject", runTask))];
  }

  createExpTaskDefinition(name: string, runner: ISQLExportInfos): ExportTaskDefinition {
    return {
      type: ExportDBObjectProvider.dbFluxType,
      name,
      runner,
    };
  }

  createExpTask(definition: ExportTaskDefinition): Task {
    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      ExportDBObjectProvider.dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          DBFLOW_SQLCLI:            definition.runner.executableCli,
          DBFLOW_DBTNS:             definition.runner.connectionTns,
          DBFLOW_DBUSER:            definition.runner.connectionUser,
          DBFLOW_DBPASS:            definition.runner.connectionPass,
          DBFLOW_SCHEMA:            definition.runner.schemaName!,
          DBFLOW_SCHEMA_NEW:        definition.runner.schemaNameNew!,
          DBFLOW_EXP_FOLDER:        definition.runner.exportFolder!,
          DBFLOW_EXP_FNAME:         definition.runner.exportFileName!,
          DBFLOW_EXP_GRANTS_W_OBJ:  ConfigurationManager.getGrantsOfViewsAndSourcesAtObject(),
          ...this.getRestEnv(definition.runner)
        },
      })

    );
    _task.presentationOptions.echo = false;

    return _task;
  }

  async prepExportInfos(schemaName:string|undefined, schemaNameNew:string|undefined): Promise<ISQLExportInfos> {
    const runner: ISQLExportInfos = {} as ISQLExportInfos;

    if (workspace.workspaceFolders) {
      const connectionUri = await getActiveFileUri(this.context);
      runner.executableCli          = ConfigurationManager.getCliToUseForCompilation();
      const activeFilePath          = connectionUri?.path;


      if (activeFilePath && fileExists(activeFilePath)) {
        // runner.schemaName             = getSchemaFromFile(activeFilePath!);

        runner.schemaName = schemaName;
        runner.schemaNameNew = schemaNameNew;

        const parts:string[] = getRelativePartsFromFile(activeFilePath);
        if (parts[0] === ConfigurationManager.getDBFolderName()) {
          runner.exportFolder           = getObjectTypePathFromFile(activeFilePath!);
          runner.exportFileName         = getObjectNameFromFile(activeFilePath!);
        }
      }

      const projectInfos = await getProjectInfos(this.context);
      await this.setInitialCompileInfo(projectInfos.dbConnMode === "REST" ? "rest_export_schema.sh" : "export_schema.sh", connectionUri!, runner);

    } else {
      throw new Error("Missing required workspace folders or schema name");
    }

    return runner;
  }

}


export function registerExportDBObjectCommand(projectInfos: IProjectInfos, context: ExtensionContext) {
  return commands.registerCommand("dbFlux.exportObject", async () => {
    // check what file has to build
    const fileName = await getWorkingFile(context);
    const relativeFileName = fileName.replace(getWorkspaceRootPath() + "/", "");


    const insideSetup = (matchRuleShort(relativeFileName, `${ConfigurationManager.getDBFolderName()}/_setup/*`) || matchRuleShort(relativeFileName, `${ConfigurationManager.getDBFolderName()}/.setup/*`) || matchRuleShort(relativeFileName, `${ConfigurationManager.getDBFolderName()}/.hooks/*`));
    const insideDb = !insideSetup && matchRuleShort(relativeFileName, `${ConfigurationManager.getDBFolderName()}/*`);

    if (insideDb) {
      if (projectInfos.isValid) {
        if (await setAppPassword(projectInfos)) {

          if (projectInfos.dbConnMode === "REST" && !(await assertRestApiLevel(projectInfos, "Export Object"))) {
            return;
          }

          const cliCheck: Promise<unknown> = projectInfos.dbConnMode === "REST"
            ? Promise.resolve()
            : which(ConfigurationManager.getCliToUseForCompilation());

          cliCheck.then(async () => {
            const schema = getSchemaFromFile(fileName, getDBFlowMode(context) === "dbFlux");
            const state:ExportSchemaWizardState = await exportObjectWizard(context, schema);

            await exportObjectRequest.run({ schemaName: state.schemaName.label, schemaNameNew: state.newSchemaName });
          }).catch(() => {
            window.showErrorMessage('dbFlux: No executable "sql" found on path!');
          });
        }
      }
    } else {
      window.showErrorMessage('dbFlux: Not a schema object selected!');
    }

  });
};

function fileExists(activeFilePath: string):boolean {
 const ret = existsSync(path.format(path.parse(activeFilePath))) || existsSync(path.format(path.parse(ltrim(activeFilePath, '/'))));
 return ret;
}
