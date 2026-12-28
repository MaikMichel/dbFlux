

import * as fs from "fs";
import * as path from "path";
import { ConfigurationManager, focusProblemPanel } from "../helper/ConfigurationManager";
import { getActiveFileUri, getApplicationIdFromPath, getPassword, getStaticReference, getWorkingFile, getWorkspaceRootPath, matchRuleShort, rtrim } from "../helper/utilities";
import { configurationReady, AbstractBashTaskProvider, buildConnectionUser, getDBFolderPath, getDBSchemaFolders, getProjectInfos, IBashInfos, inferProjectMode, IProjectInfos } from "./AbstractBashTaskProvider";
import { CompileTaskStore, setAdminPassword, setAdminUserName, setAppPassword } from "../stores/CompileTaskStore";
import { commands, ExtensionContext, QuickPickItem, ShellExecution, Task, TaskDefinition, TaskProvider, TaskScope, Uri, window, workspace } from "vscode";
import { Terserer } from "../templaters/Terserer";
import { Uglifyer } from "../templaters/Uglifyer";
import { SimpleUploader } from "../templaters/SimpleUploader";
import { ReportTemplater } from "../templaters/ReportTemplater";
import fetch from "node-fetch";

import { compileFileRequest, compileSchemasRequest } from "../stores/TaskRunRequest";
import { homedir } from "os";
import { LoggingService } from "../helper/LoggingService";
import { restServerReady } from "../helper/RestApiUtils";
import { enableWarningsSetting } from "../helper/PlsqlWarnings";
import { singleProxyCheck } from "../helper/SingleProxyCheck";
import { refuseInRestMode } from "../helper/ModeGuard";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const which = require('which');

interface OraTaskDefinition extends TaskDefinition {
  name:   string;
  runner: ICompileInfos;
}

interface ILockedFile {
  isLocked:boolean
  user:string
}

interface ICompileInfos extends IBashInfos {
  activeFile:         string;
  relativeWSPath:     string;
  executableCli:      string;
  moveYesNo:          string;
  enableWarnings:     string;
  trgRunsConn:        string;
  trgRunsFile:        string;
  trgCallsConn:       string;
  trgCallsMethod:     string;
  trgCallsTFile:      string;
  additionalOutput:   string;
  onlyTriggerRun:     string;
  useSQLErrorLog:     string;
}


export class CompileTaskProvider extends AbstractBashTaskProvider implements TaskProvider {
  provideTasks(): Thenable<Task[]> | undefined {
    const request = compileFileRequest.take();
    return request ? this.getCompileTasks(request.onlyTrigger) : Promise.resolve([]);
  }

  resolveTask(task: Task): Task | undefined {
    return task;
  }

  async getCompileTasks(onlyTrigger: boolean): Promise<Task[]> {
    const result: Task[] = [];

    const compileTask: ICompileInfos = await this.prepCompInfos();

    if (compileTask.activeFile) {
      result.push(this.createOraTask(this.createOraTaskDefinition("compileFile", compileTask), onlyTrigger));
    }

    return Promise.resolve(result);
  }

  createOraTaskDefinition(name: string, runner: ICompileInfos): OraTaskDefinition {
    return {
      type: CompileTaskProvider.dbFluxType,
      name,
      runner,
    };
  }

  createOraTask(definition: OraTaskDefinition, onlyTrigger: boolean): Task {
    const _task = new Task(
      definition,
      TaskScope.Workspace,
      definition.name,
      CompileTaskProvider.dbFluxType,
      new ShellExecution(definition.runner.runFile, {
        env: {
          DBFLOW_DBTNS:             definition.runner.connectionTns,
          DBFLOW_DBUSER:            definition.runner.connectionUser,
          DBFLOW_DBPASS:            definition.runner.connectionPass,
          DBFLOW_FILE:              definition.runner.activeFile,
          DBFLOW_WSPACE:            definition.runner.relativeWSPath,
          DBFLOW_SQLCLI:            definition.runner.executableCli,
          DBFLOW_MOVEYN:            definition.runner.moveYesNo,
          DBFLOW_ENABLE_WARNINGS:   definition.runner.enableWarnings,
          DBFLOW_ADDITIONAL_OUTPUT: definition.runner.additionalOutput,

          DBFLOW_TRIGGER_ONLY:      onlyTrigger?"YES":"NO",
          DBFLOW_CONN_RUNS:         definition.runner.trgRunsConn,
          DBFLOW_FILE_RUNS:         definition.runner.trgRunsFile,

          DBFLOW_CONN_CALLS:        definition.runner.trgCallsConn,
          DBFLOW_METHOD_CALLS:      definition.runner.trgCallsMethod,
          DBFLOW_METHOD_TFILES:     definition.runner.trgCallsTFile,

          DBFLOW_COLOR_ON:          definition.runner.coloredOutput,
          DBFLOW_USE_SLOG:          definition.runner.useSQLErrorLog,

          DBFLOW_TARGET_APP_ID:    CompileTaskStore.getInstance().targetApplicationID + "",
          DBFLOW_TARGET_WORKSP:    CompileTaskStore.getInstance().targetWorkspace + "",

          ...this.getDBFlowVarEnv(),
          ...this.getRestEnv(definition.runner)
        },
      }),
      ["$dbflux-plsql"]
    );
    _task.presentationOptions.echo = false;
    _task.presentationOptions.focus = true;
    return _task;
  }


  async prepCompInfos(): Promise<ICompileInfos> {
    const runner: ICompileInfos = {} as ICompileInfos;
    const fileUri:Uri|undefined = await getActiveFileUri(this.context);
    const pInfo = await getProjectInfos(this.context);

    if (fileUri !== undefined) {
      await this.setInitialCompileInfo(pInfo.dbConnMode === "REST" ? "rest_compile.sh" : "deploy.sh", fileUri, runner);


      runner.activeFile             = fileUri.fsPath.split(path.sep).join(path.posix.sep);
      runner.relativeWSPath         = workspace.asRelativePath(runner.activeFile);
      runner.executableCli          = ConfigurationManager.getCliToUseForCompilation();
      runner.useSQLErrorLog         = ConfigurationManager.getUseSQLplusSPERRORLOGTable()?"YES":"NO";
      runner.moveYesNo              = "NO";


      runner.enableWarnings         = enableWarningsSetting(pInfo);

      // if we are on static and a file with runner.activeFile.sql exists then we are uploading to
      // apex and hopefully build the sql file ...
      const insideStatics = matchRuleShort(runner.relativeWSPath, runner.projectInfos.isFlexMode ? 'static/*/*/f*/src/*' : 'static/f*/src/*');
      const insidePlugins = matchRuleShort(runner.relativeWSPath, runner.projectInfos.isFlexMode ? 'plugin/*/*/f*/*' : 'plugin/f*/*');
      if ((insideStatics || insidePlugins) && fs.existsSync(runner.activeFile + ".sql")) {
        runner.activeFile += ".sql";
        runner.moveYesNo = "YES";
        runner.additionalOutput = "Reference file by using: " + getStaticReference(runner.relativeWSPath+".sql", runner.projectInfos.isFlexMode);
      }



      if (matchRuleShort(runner.connectionPass, "${*}") || matchRuleShort(runner.connectionUser, "${*}") || matchRuleShort(runner.connectionPass, "${*}")) {
        window.showErrorMessage("dbFlux: Sourcing or parameters not supported");
        throw new Error("dbFlux: Sourcing or parameters not supported");
      }

      // Trigger?
      this.setCustomTriggerRuns(runner);

      // Calls?
      this.setCustomTriggerCalls(runner);
    }

    return runner;
  }

  setCustomTriggerRuns(compInfos: ICompileInfos): void {
    const myList:any[] = [];

    ConfigurationManager.getCustomTriggerRuns().forEach((runner)=>{
      if (compInfos.activeFile.match(runner.triggeringExpression)) {
        const obj = {
          "connection": this.getConnection(compInfos.projectInfos, runner.runFile, true),
          "file": '@' + runner.runFile + ((runner.runFileParameters) ? " " + runner.runFileParameters.map((item)=>`"${item}"`) .join(" ") : "")
        };
        myList.push(obj);
      }
    });

    // ° as separator, like the custom trigger calls: a password may contain a comma
    compInfos.trgRunsConn = myList.map((elem)=>elem.connection).join('°');
    compInfos.trgRunsFile = myList.map((elem)=>elem.file).join('°');
  }

  setCustomTriggerCalls(compInfos: ICompileInfos): void {
    const myList:any[] = [];

    ConfigurationManager.getCustomTriggerCalls().forEach((runner)=>{
      if (compInfos.activeFile.match(runner.triggeringExpression)) {
        const obj = {
          "connection": this.getConnection(compInfos.projectInfos, runner.runMethodTargetFile, true),
          "method": runner.runMethod,
          "tfile": runner.runMethodTargetFile
        };
        myList.push(obj);
      }
    });

    compInfos.trgCallsConn = myList.map((elem)=>elem.connection).join('°');
    compInfos.trgCallsMethod = myList.map((elem)=>elem.method).join('°');
    compInfos.trgCallsTFile = myList.map((elem)=>elem.tfile).join('°');
  }

}


export function registerCompileSchemasCommand(projectInfos: IProjectInfos, context: ExtensionContext) {
  return commands.registerCommand("dbFlux.compileSchemas", async () => {

    if (configurationReady(projectInfos)) {
      if (await setAppPassword(projectInfos)) {

        let schemaSelected: boolean = false;
        const dbSchemaFolders = await getDBSchemaFolders();
        if (dbSchemaFolders.length > 1) {

          // preselect folders/schemas based on last choice
          const selectedFolders  = (context.workspaceState.get("dbFlux_last_compiled_folders")!+"").split("|");
          dbSchemaFolders.forEach((v)=>{
            v.picked = selectedFolders.includes(v.description!);
          });

          const items: QuickPickItem[] | undefined = await window.showQuickPick(dbSchemaFolders, {
            canPickMany: true, placeHolder: 'Choose Schema to compile'
          });

          schemaSelected = (items !== undefined && items?.length > 0);
          CompileTaskStore.getInstance().selectedSchemas = items?.map(function (element) { return element.description!; });

          // store choice for next use
          context.workspaceState.update("dbFlux_last_compiled_folders", CompileTaskStore.getInstance().selectedSchemas?.join("|"));
        } else if (dbSchemaFolders.length === 1) {
          schemaSelected = true;
          CompileTaskStore.getInstance().selectedSchemas = dbSchemaFolders?.map(function (element) { return element.description!; });
        }

        if (schemaSelected) {
          const options = [{label:"Invalid", description: "Only invalid object will be compiled"},{label:"All", description: "All objects will be compiled"}];
          const compileOption: QuickPickItem | undefined = await window.showQuickPick(options, {
            canPickMany: false, placeHolder: 'Compile all or just the invalide ones'
          });


          if (compileOption !== undefined) {

            if (!(await restServerReady(context, "Compile Schemas"))) {
              return;
            }

            const cliCheck: Promise<unknown> = projectInfos.dbConnMode === "REST"
              ? Promise.resolve()
              : which(ConfigurationManager.getCliToUseForCompilation());

            cliCheck.then(async () => {
              await compileSchemasRequest.run({ compileOption: compileOption.label });
            }, reportMissingCli).catch(reportCommandError);
          }
        }
      }
    }
  });
}

// only the which check of the SQL client ends here
function reportMissingCli(e: unknown) {
  LoggingService.logError(`dbFlux: No executable ${ConfigurationManager.getCliToUseForCompilation()} found on path!`, e);
  window.showErrorMessage(`dbFlux: No executable ${ConfigurationManager.getCliToUseForCompilation()} found on path!`);
}

// any other error of a command, shown once with its own message
function reportCommandError(e: unknown) {
  const message = `dbFlux: ${e instanceof Error ? e.message : String(e)}`;
  LoggingService.logError(message, e);
  window.showErrorMessage(message);
}

export function registerCompileFileCommand(projectInfos: IProjectInfos, context: ExtensionContext, commandKey: string = 'dbFlux.compileFile') {


  return commands.registerCommand(commandKey, async () => {
    LoggingService.logDebug(`Enter commandKey`);

    // rest_compile.sh reads only DBFLOW_FILE, so custom trigger runs/calls would be ignored silently
    if (commandKey === 'dbFlux.runTriggerForCurrentFile' && refuseInRestMode(projectInfos, "Run trigger for current File")) {
      return;
    }

    const fileUri:Uri|undefined = window.activeTextEditor?.document.uri;
    if (fileUri !== undefined) {
      LoggingService.logInfo(`saving file`);
      await window.activeTextEditor?.document.save();
    }

    LoggingService.logDebug(`Reading Configuration`);
    const compTaskStoreInstance = CompileTaskStore.getInstance();
    const dbLockService = ConfigurationManager.isDBLockEnabled();

    if (configurationReady(projectInfos)) {
      LoggingService.logDebug(`Configuration is valid.`);
      // check what file has to build
      const fileName = await getWorkingFile(context);
      const relativeFileName = fileName.replace(getWorkspaceRootPath() + "/", "");

      LoggingService.logDebug(`File to compile is: ${relativeFileName}`);

      const insideSetup = (matchRuleShort(relativeFileName, `${ConfigurationManager.getDBFolderName()}/_setup/*`) || matchRuleShort(relativeFileName, `${ConfigurationManager.getDBFolderName()}/.setup/*`));
      const insideDb = !insideSetup && matchRuleShort(relativeFileName, `${ConfigurationManager.getDBFolderName()}/*`);
      const insideStatics = matchRuleShort(relativeFileName, projectInfos.isFlexMode ? 'static/*/*/f*/src/*' : 'static/f*/src/*');
      const insidePlugins = matchRuleShort(relativeFileName, projectInfos.isFlexMode ? 'plugin/*/*/f*/*/src/*' : 'plugin/f*/*/src/*');
      const insideReports = matchRuleShort(relativeFileName, 'reports/*');
      const insideAPEX = matchRuleShort(relativeFileName, 'apex/*');
      const insideREST = matchRuleShort(relativeFileName, 'rest/*');
      const fileExtension: string = "" + relativeFileName.split('.').pop();
      const extensionAllowed = ConfigurationManager.getKnownSQLFileExtensions();

      // REST has no admin connection: rest_compile.sh would run the file as the REST app schema
      if (insideSetup && refuseInRestMode(projectInfos, `Compiling files in ${ConfigurationManager.getDBFolderName()}/_setup`)) {
        return;
      }

      // Set password and userinfo to taskStore
      let appPasswordAvailable = false;
      if (insideSetup) {
        LoggingService.logDebug(`inside setup, check admin pass`);
        await setAdminUserName(projectInfos);
        await setAdminPassword(projectInfos);
      } else {
        LoggingService.logDebug(`outside setup, check application pass`);
        appPasswordAvailable = await setAppPassword(projectInfos, context, relativeFileName);
      }

      if ((insideSetup
        && (compTaskStoreInstance.adminPwd !== undefined
          && compTaskStoreInstance.adminUser !== undefined))
        || (!insideSetup
          && appPasswordAvailable)) {

        const cliCheck: Promise<unknown> = projectInfos.dbConnMode === "REST"
          ? Promise.resolve()
          : which(ConfigurationManager.getCliToUseForCompilation());

        cliCheck.then(async () => {


          let compilable = true;
          if (dbLockService) {
            LoggingService.logDebug(`dbLockService is activated, validating locked state`);
            try {
              const locked:ILockedFile = await isfileLockedByAnotherUser(projectInfos.projectName!, relativeFileName);
              const currentUser = process.env.username?process.env.username:path.basename(homedir());

              if (locked.isLocked && locked.user !== currentUser) {
                LoggingService.logInfo(`File is locked by User ${locked.user}. You have to unlock the file first!`);

                compilable = false;
                await window.showWarningMessage(`File is locked by User ${locked.user}. You have to unlock the file first!`);
              }
            } catch (e:any) {
              LoggingService.logError(`Error occured`, e);
              await window.showErrorMessage(`dbFlux (dbLock): ${e}!`);
            }
          }

          if (compilable) {
            LoggingService.logDebug(`File is not locked, try to check if we can compile`);

            const runCompileTask = () => compileFileRequest.run({ onlyTrigger: commandKey !== 'dbFlux.compileFile' });

            LoggingService.logDebug(`Evaluate`, {
                "extensionAllowed": extensionAllowed.map(ext => ext.toLowerCase()).includes(fileExtension.toLowerCase()),
                "insideSetup"     : insideSetup,
                "insideDb"        : insideDb,
                "insideREST"      : insideREST,
                "insideAPEX"      : insideAPEX
              }
            );

            // before the target app prompt and the generated upload files. Only a report file (merged into its
            // template) and an unsupported file start no task.
            const isSqlFile = extensionAllowed.map(ext => ext.toLowerCase()).includes(fileExtension.toLowerCase());
            if ((isSqlFile || insideStatics || insidePlugins) && !(await restServerReady(context, "Compile current File"))) {
              return;
            }

            // Reset target props
            CompileTaskStore.getInstance().targetApplicationID = undefined;
            CompileTaskStore.getInstance().targetWorkspace = undefined;

            if (extensionAllowed.map(ext => ext.toLowerCase()).includes(fileExtension.toLowerCase()) && (insideSetup || insideDb || insideREST || insideAPEX)) {
              if (insideAPEX && path.basename(relativeFileName) === "install.sql") {
                LoggingService.logDebug(`We are inside apex and running an install.sql file`);

                CompileTaskStore.getInstance().targetApplicationID = await askForTargetAppID(relativeFileName, projectInfos.isFlexMode);
                if (CompileTaskStore.getInstance().targetApplicationID === undefined) {
                  return;
                }
                CompileTaskStore.getInstance().targetWorkspace = await getTargetWorkspaceName(relativeFileName, projectInfos);
                if (CompileTaskStore.getInstance().targetWorkspace === undefined) {
                  await window.showWarningMessage(`Unknown Workspace! Missing item in project configuration?`);
                  return;
                }
              }


              // SINGLE: warn about a leftover proxy setup, runs in the background and never holds back the compile
              if (insideDb) {
                singleProxyCheck.start({ ...projectInfos, schemaFolder: relativeFileName.split("/")[1] }, ConfigurationManager.getCliToUseForCompilation(), getPassword(projectInfos, projectInfos.dbAppUser ?? "", false, context));
              }

              LoggingService.logDebug(`call the compile Task itself: "dbFlux: compileFile"`);
              runCompileTask();

              // when configured, the problem panel will be focused
              focusProblemPanel();

            } else if (insideStatics && ['js'].includes(fileExtension.toLowerCase())) {
              LoggingService.logDebug(`We are inside statics an there inside "js", so just call Terserer to minify JavaScript`);

              // Minify and create JS-Maps when needed
              const tersered = new Terserer(fileName, projectInfos.isFlexMode);
              const success = await tersered.genFile();
              if (success) {
                LoggingService.logDebug(`call the compile Task itself: "dbFlux: compileFile" to run generated files`);
                runCompileTask();
              } else {
                LoggingService.logError("dbFlux/terser: " + tersered.getLastErrorMessage());
                window.showErrorMessage("dbFlux/terser: " + tersered.getLastErrorMessage());
              }
            } else if (insideStatics && ['css'].includes(fileExtension.toLowerCase())) {
              LoggingService.logDebug(`We are inside statics an there inside "css", so just call Uglifyer to minify JavaScript`);

              // Minify CSS
              const uglifyer = new Uglifyer(fileName, projectInfos.isFlexMode);
              await uglifyer.genFile();

              LoggingService.logDebug(`call the compile Task itself: "dbFlux: compileFile" to run generated files`);
              runCompileTask();
            } else if (insideStatics) {
              LoggingService.logDebug(`We are inside statics an there not in inside "css,js"`);

              // Otherwise (not JS or CSS) simple upload the file
              const simpleUploader = new SimpleUploader(projectInfos.isFlexMode);
              await simpleUploader.genFile(fileName);

              LoggingService.logDebug(`call the compile Task itself: "dbFlux: compileFile" to run generated files`);
              runCompileTask();
            } else if (insidePlugins && ['js'].includes(fileExtension.toLowerCase())) {
              LoggingService.logDebug(`We are plugins plugin an there inside "js", so just call Terserer to minify JavaScript`);

              // Minify and create JS-Maps when needed
              const tersered = new Terserer(fileName, projectInfos.isFlexMode);
              const success = await tersered.genFile(true);
              if (success) {
                LoggingService.logDebug(`call the compile Task itself: "dbFlux: compileFile" to run generated files`);
                runCompileTask();
              } else {
                LoggingService.logError("dbFlux/terser: " + tersered.getLastErrorMessage());
                window.showErrorMessage("dbFlux/terser: " + tersered.getLastErrorMessage());
              }
            } else if (insidePlugins && ['css'].includes(fileExtension.toLowerCase())) {
              LoggingService.logDebug(`We are plugins plugin an there inside "css", so just call Uglifyer to minify JavaScript`);

              // Minify CSS
              const uglifyer = new Uglifyer(fileName, projectInfos.isFlexMode);
              await uglifyer.genFile(true);

              LoggingService.logDebug(`call the compile Task itself: "dbFlux: compileFile" to run generated files`);
              runCompileTask();
            } else if (insidePlugins) {
              LoggingService.logDebug(`We are inside plugins an there not in inside "css,js"`);

              // Otherwise (not JS or CSS) simple upload the file
              const simpleUploader = new SimpleUploader(projectInfos.isFlexMode);
              await simpleUploader.genFile(fileName, true);

              LoggingService.logDebug(`call the compile Task itself: "dbFlux: compileFile" to run generated files`);
              runCompileTask();
            } else if (insideReports && !extensionAllowed.map(ext => ext.toLowerCase()).includes(fileExtension.toLowerCase())) {
              LoggingService.logDebug(`We are inside reports, let's try to search for a template`);

              const reportTemplater = new ReportTemplater(fileName);
              await reportTemplater.genFile();
            } else if (insideReports || !(insideDb || insideREST || insideAPEX || insideSetup || insideStatics) && extensionAllowed.map(ext => ext.toLowerCase()).includes(fileExtension.toLowerCase())) {
              LoggingService.logDebug(`We are inside reports or elsewhere but not inside DB, REST, APEX, Static. Let's try to run that file anyway`);

              const dbSchemaFolders = await getDBSchemaFolders();
              LoggingService.logDebug(`Schemafolder: `, dbSchemaFolders);

              // check if folder contains dbSchemaFolder
              const folderParts = relativeFileName.split("/");
              let scheme:string|undefined = undefined;
              for (const part of folderParts) {
                if (scheme === undefined) {

                  for(const schema of dbSchemaFolders) {
                    if (scheme === undefined && part.includes(schema.label)) {
                      scheme = schema.label;
                      CompileTaskStore.getInstance().selectedSchemas = [schema.description!];
                    }
                  };

                }
              };

              // scheme, when schema include as file name, otherwise selected on
              const schemaSelected: boolean = (scheme !== undefined) || await selectSchema(dbSchemaFolders);
              if (schemaSelected) {
                LoggingService.logDebug(`call the compile Task itself: "dbFlux: compileFile" to run selected file`);
                runCompileTask();
              }
            } else {
              LoggingService.logWarning(`Current filetype or location is not supported by dbFlux ...`);
              window.showWarningMessage('Current filetype or location is not supported by dbFlux ...');
            }
          }
        }, reportMissingCli).catch(reportCommandError);



      } else {
        LoggingService.logError(`incomplete credentials provided ... nothing to do ...`);
        window.showWarningMessage('incomplete credentials provided ... nothing to do ...');
      }
    }
  });
}

export async function selectSchema(dbSchemaFolders: QuickPickItem[]) {
  let schemaSelected: boolean = false;
  if (dbSchemaFolders.length > 1) {
    const item: QuickPickItem | undefined = await window.showQuickPick(dbSchemaFolders, {
      canPickMany: false, placeHolder: 'Choose Schema to execute this file'
    });
    schemaSelected = (item !== undefined);
    CompileTaskStore.getInstance().selectedSchemas = [item?.description!];
  } else if (dbSchemaFolders.length === 1) {
    schemaSelected = true;
    CompileTaskStore.getInstance().selectedSchemas = dbSchemaFolders?.map(function (element) { return element.description!; });
  }
  return schemaSelected;
}

async function isfileLockedByAnotherUser(projectName: string, relativeFileName: string):Promise<ILockedFile> {
  const element:ILockedFile = {isLocked:false, user:""};
  const urlEncodedFile = encodeURIComponent(relativeFileName!);
  const urlFromSettings = rtrim(ConfigurationManager.getDBLockRESTUrl(), "/");
  const url = `${urlFromSettings}/dblock/v1/file/${projectName.toLowerCase()}?filename=${urlEncodedFile}`;
  const options = {
    method: 'GET',
    headers: { Accept: '*/*',
              'User-Agent': 'VSCode (dbFlux)',
              'mandant': ConfigurationManager.getDBLockMandantToken()
            }
  };

  const response = await fetch(url, options);
  if (response.ok) {
    const data = await response.json();

    if (data.items.length > 0) {
      element.isLocked = true;
      element.user = data.items[0].lfs_user?data.items[0].lfs_user:"unknown";

      LoggingService.logError(`File is locked by ${element.user}`);
    } else {
      LoggingService.logError(`File is not locked`);
    }
  } else {
    LoggingService.logError(`Response status from ${urlFromSettings} was ${response.status}`);
  }

  return element;
}


export function registerRunSQLcli(projectInfos: IProjectInfos, command: string, cli: string, context: ExtensionContext) {
  return commands.registerCommand(command, async () => {
    // a terminal needs a TNS connection; in REST the password would be the API key
    if (refuseInRestMode(projectInfos, cli === "sqlplus" ? "Run SQL+" : "Run SQLcl")) {
      return;
    }
    let dbSchemaFolders = await getDBSchemaFolders();
    if (dbSchemaFolders.length === 0) {
      // no db/ folder: like dbFlow's exec-sql.sh, SINGLE and MULTI connect with the configured schemas
      if (projectInfos.isFlexMode) {
        window.showInformationMessage("dbFlux: no schema folders found under db/, nothing to connect to.");
        return;
      }
      dbSchemaFolders = configuredSchemaItems(projectInfos);
    }
    const schemaSelected: boolean = await selectSchema(dbSchemaFolders);
    const selectedSchemas = CompileTaskStore.getInstance().selectedSchemas;

    if (schemaSelected && selectedSchemas) {
      const schemaFolder = selectedSchemas[0].split("/")[1]?.toLowerCase();
      // everything in the setup folder runs with admin user and admin password, never the app password
      const insideSetup = schemaFolder === "_setup" || schemaFolder === ".setup";

      let connectionUser: string;
      let passWord: string | undefined;
      if (insideSetup) {
        await setAdminUserName(projectInfos);
        await setAdminPassword(projectInfos);
        connectionUser = CompileTaskStore.getInstance().adminUser ?? "";
        passWord = CompileTaskStore.getInstance().adminPwd;
        if (!connectionUser) {
          passWord = undefined;
        }
      } else {
        connectionUser = buildConnectionUser(projectInfos, selectedSchemas[0], undefined);
        // getPassword prefers a schema password and falls back to the app password
        passWord = await setAppPassword(projectInfos, context, `${selectedSchemas[0]}/`)
          ? getPassword(projectInfos, connectionUser, false, context)
          : undefined;
      }

      if (!passWord) {
        // password prompt was cancelled or no password is known for this user
        window.showErrorMessage(`dbFlux: No password available for ${connectionUser || "the connection user"}, ${cli} was not started.`);
      } else {
        const termName = cli;

        // pass the connect string as $1, so bash doesn't interpret special chars in the password
        // a double quote can't be escaped inside the quoted password of a connect string,
        // so treat such a password as missing and ask for one in VS Code
        if (passWord.includes('"')) {
          passWord = await window.showInputBox({ prompt: `dbFlux: The stored password contains a double quote and can't be used for ${cli}. Enter a password without one for ${connectionUser}@${projectInfos.dbTns}`, placeHolder: "Password", password: true });
          if (!passWord) {
            return;
          }
          if (passWord.includes('"')) {
            window.showErrorMessage(`dbFlux: A password with a double quote can't be used for ${cli}.`);
            return;
          }
        }
        const connectString = `${connectionUser}/"${passWord}"@${projectInfos.dbTns}`;
        const term = window.createTerminal(termName, 'bash', ['-cl', cli + ' "$1"', cli, connectString]);

          // listen only for this terminal and remove the listener once it is closed
          const closeListener = window.onDidCloseTerminal(event => {
            if (event === term) {
              term.dispose();
              closeListener.dispose();
            }
          });

          term.show(true);

          commands.executeCommand("workbench.action.terminal.focus");

      }
    }
  });
}

// the schemas of build.env / the project config as schema folder items (db/<schema>).
// Without a project mode it is inferred like at load time (see CLAUDE.md "Missing project mode").
function configuredSchemaItems(projectInfos: IProjectInfos): QuickPickItem[] {
  const projectMode = projectInfos.projectMode ?? inferProjectMode(getDBFolderPath(), projectInfos);
  const schemas = projectMode.toUpperCase() === "MULTI"
    ? [projectInfos.dataSchema, projectInfos.logicSchema, projectInfos.appSchema]
    : [projectInfos.appSchema];
  const dbFolderName = ConfigurationManager.getDBFolderName();
  return schemas.filter(schema => !!schema).map(schema => {
    const folder = schema.toLowerCase();
    return { label: folder, description: `${dbFolderName}/${folder}`, alwaysShow: true };
  });
}

async function askForTargetAppID(file:string, isFlexMode:boolean): Promise<number|undefined> {
  const sourceAppID = getApplicationIdFromPath(file, isFlexMode);
  const value:string | undefined = await window.showInputBox({ prompt: "Target APP ID", placeHolder: "Enter target APP ID", value: sourceAppID });
  return value ? Number.parseInt(value).valueOf() : undefined;
}

async function getTargetWorkspaceName(file:string, projectInfos:IProjectInfos): Promise<string|undefined> {
  // rest_compile always imports into its own workspace, so a missing setting doesn't stop the import
  if (projectInfos.dbConnMode === "REST") {
    return projectInfos.restWorkspace ?? projectInfos.workspace ?? "";
  }
  // when FlexMode from file
  if (projectInfos.isFlexMode){
    // */[static|apex]/scheman_name/workspace_name/f_with_app_id/src/*
    const wsRoot = getWorkspaceRootPath();
    const parts = file.replace(wsRoot+"/", "").split("/");
    return parts[2];
  } else {
    return projectInfos.workspace;
  }
}
