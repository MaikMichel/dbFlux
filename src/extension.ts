import { commands, ExtensionContext, StatusBarAlignment, StatusBarItem, tasks, TextEditor, window, workspace } from "vscode";

import { basename, join } from "path";
import { registerCompileFileCommand, registerCompileSchemasCommand, registerRunSQLcli } from "./provider/CompileTaskProvider";
import { registerExportAPEXCommand, registerExportAPEXPluginCommand } from "./provider/ExportTaskProvider";

import { registerExportRESTCommand } from "./provider/RestTaskProvider";
import { applyFileExists, ensureApplyEnvIgnored, getDBFlowMode, getProjectInfos, setActiveProjectInfos, setProjectContextKeys } from "./provider/AbstractBashTaskProvider";
import { openCoverageResult, openTestResult, registerExecuteTestPackageCommand, registerExecuteTestPackageCommandWithCodeCoverage, registerExecuteTestsTaskCommand } from "./provider/TestTaskProvider";
import { ConfigurationManager, removeDBFluxConfig, rmDBFluxConfig, showConfig } from "./helper/ConfigurationManager";
import { DBFluxConfigPanel, registerConfigureProject } from "./ui/DBFluxConfigPanel";
import { LoggingService } from './helper/LoggingService';
import { registerEnableFlexModeCommand, registerResetPasswordCommand } from './wizards/InitializeProjectWizard';
import { callSnippet, createObjectWizard, createTableDDL } from './wizards/CreateObjectWizard';
import { registerAddApplicationCommand, registerAddApplicationPluginCommand, registerAddCustomtriggerRunCommand, registerAddHookFileCommand, registerAddReportTypeFolderCommand, registerAddRESTModuleCommand, registerAddSchemaCommand, registerAddStaticApplicationFolderCommand, registerAddWorkspaceCommand, registerCopySelectionWithFilenameToClipBoard, registerJoinFromFilesCommand, registerOpenSpecOrBody, registerReverseBuildFromFilesCommand, registerSplitToFilesCommand } from "./provider/AddFolderCommands";
import { registerWrapLogSelection, registerWrapLogSelectionDown, registerWrapLogSelectionUp } from "./provider/WrapLogProvider";
import { revealItemWizard } from "./wizards/RevealItemWizard";
import { registerExportDBObjectCommand, registerExportDBSchemaCommand } from "./provider/ExportDBSchemaProvider";
import { extensionManager } from "./provider/UpdateInfoProvider";
import { registerLockCurrentFileCommand, registerRefreshLockedFiles, registerUnLockCurrentFileCommand, ViewFileDecorationProvider } from "./provider/ViewFileDecorationProvider";
import { registerExportCurrentStaticFileCommand, registerExportStaticFilesCommand } from "./provider/ExportStaticFilesProvider";
import { registerRemoveCurrentStaticFileCommand } from "./provider/RemoveStaticFileProvider";
import { DBLockTreeView } from "./ui/DBLockTreeView";

import { registerConvert2dbFLow } from "./provider/ConvertToDBFlow";
import { registerCreateDBFlowProject } from "./provider/GenerateDBFlowProjectProvider";
import { registerAddFeatureSet, registerSyncFeatureSet } from "./provider/FeatureStoreProvider";
import { createObjectTypeSnippetWizard } from "./wizards/CreateObjectTypeSnippetWizzard";
import { showTableDetailsWizard } from "./wizards/ShowTableDetailsWizards";
import { DBFluxTableDetails } from "./ui/DBFluxTableDetails";
import { addColumnSnippet } from "./wizards/AddColumnSnippet";
import { getWorkspaceRootPath, showInformationProgress } from "./helper/utilities";
import { registerExportCurrentPluginFileCommand, registerExportPluginFilesCommand } from "./provider/ExportPluginFilesProvider";
import { registerSetSchemaPassword } from "./provider/SetSchemaPassword";
import { existsSync } from "fs";
import { registerShowRESTCompileGuide } from "./provider/RESTCompileGuideProvider";
import { registerTaskProviders } from "./provider/TaskProviders";




// import { PlsqlCompletionItemProvider } from "./provider/PlsqlCompletionItemProvider";
// import { ApplicationItemsCompletitionProvider } from "./provider/ApplicationItemsCompletitionProvider";


// a file in <db folder>/<schema>/tests/packages (relative path)
export function isInTestFolder(relativePath: string): boolean {
  const [dbFolder, schema, tests, packages, file] = relativePath.split("/");
  return dbFolder === ConfigurationManager.getDBFolderName() && !!schema && tests === "tests" && packages === "packages" && !!file;
}

// a file below a schema folder of the db folder (relative path)
export function isInDbFolder(relativePath: string): boolean {
  const dbFolder = `${ConfigurationManager.getDBFolderName()}/`;
  return relativePath.startsWith(dbFolder) && relativePath.slice(dbFolder.length).includes("/");
}

export async function activate(context: ExtensionContext) {
  LoggingService.logDebug('Initialize Extension Manager');

  await extensionManager.init(context);
  const installationType = extensionManager.getInstallationType();

  if ((installationType.update) && await extensionManager.askShowChangelog()) {
    extensionManager.showChangeLog();
  }


  LoggingService.logDebug('Register global Commands');
  context.subscriptions.push(registerConfigureProject('dbFlux.initializeProject', context));
  context.subscriptions.push(registerConfigureProject('dbFlux.configureProject', context));
  context.subscriptions.push(registerCreateDBFlowProject("dbFlux.initialize.dbFlow.Project", context));
  context.subscriptions.push(registerCreateDBFlowProject("dbFlux.configure.dbFlow.Project", context));
  context.subscriptions.push(commands.registerCommand("dbFlux.reloadExtension", async () => {
    deactivate();
    // splice: disposed subscriptions must not stay in the list and pile up with every reload
    for (const sub of context.subscriptions.splice(0)) {
      try {
        sub.dispose();
      } catch (e) {
        console.error(e);
      }
    }
    try {
      await activate(context);
    } catch (e) {
      LoggingService.logError('Reload dbFlux failed', e);
      window.showErrorMessage(`dbFlux: Reload failed: ${e instanceof Error ? e.message : e}`);
    }
  }));

  // Wrap Selection for Logging
  context.subscriptions.push(registerWrapLogSelection());
  context.subscriptions.push(registerWrapLogSelectionDown());
  context.subscriptions.push(registerWrapLogSelectionUp());

  // REST Compile Installation Guide (global — no project required)
  context.subscriptions.push(registerShowRESTCompileGuide('dbFlux.showRESTCompileGuide', context));

  // one provider per task type; commands submit a run request instead of registering their own
  registerTaskProviders(context);

  // a new dbFlow project: until this reload dbFlux is not active in the folder, so nothing below is registered
  tasks.onDidEndTask((e) => {
    if (e.execution.task.definition.type === "dbFlux" && e.execution.task.name === "createDBFlow") {
      window.showInformationMessage(`dbFlow Project initialized, reloading extension settings`);
      commands.executeCommand("dbFlux.reloadExtension");
    }
  }, undefined, context.subscriptions);

  LoggingService.logDebug('Determining Mode');
  const dbFluxMode = getDBFlowMode(context);

  // Following makes only sense, when project is allready configured
  if (   workspace.workspaceFolders
      && dbFluxMode !== undefined
      && ( (dbFluxMode === "dbFlux") || (dbFluxMode === "dbFlow"
      && applyFileExists()))) {



    const projectInfos = await getProjectInfos(context);
    setActiveProjectInfos(projectInfos);
    LoggingService.logInfo(`Mode is ${dbFluxMode} and FlexMode is ${projectInfos.isFlexMode}`);


    LoggingService.logDebug('Setting static Context Infos');
    commands.executeCommand("setContext", "inDbFlowProject", true);
    commands.executeCommand("setContext", "dbLockEnabled", ConfigurationManager.isDBLockEnabled());
    setProjectContextKeys(projectInfos, context);

    const updateContext = (editor?: TextEditor) => {
      LoggingService.logDebug('Setting dynamic Context Infos');
      const uri = editor?.document?.uri;
      const relativePath = uri && workspace.getWorkspaceFolder(uri) ? workspace.asRelativePath(uri) : undefined;
      commands.executeCommand("setContext", "isInTestDir", relativePath !== undefined && isInTestFolder(relativePath));
      commands.executeCommand("setContext", "isInDbFolder", relativePath !== undefined && isInDbFolder(relativePath));
    };

    // check at start
    updateContext(window.activeTextEditor);

    // Listen to changes
    context.subscriptions.push(
        window.onDidChangeActiveTextEditor(updateContext)
    );


    LoggingService.logDebug('Generate StatusBar and Item');
    const myStatusBarItem: StatusBarItem = window.createStatusBarItem(StatusBarAlignment.Left, 100);
    myStatusBarItem.command = 'dbFlux.showConfig';
    myStatusBarItem.text = `$(database) ${dbFluxMode}`;

    if (dbFluxMode === "dbFlux") {
      myStatusBarItem.tooltip = `dbFlux: configuration found in workspaceState`;

      // Commands to view and remove dbFlux - Config
      context.subscriptions.push(commands.registerCommand('dbFlux.showConfig', () => DBFluxConfigPanel.createOrShow(context)));
      context.subscriptions.push(commands.registerCommand('dbFlux.removeConfiguration', () => removeDBFluxConfig(context)));

      // this for migration of old Storage of PWD
      if (context.workspaceState.get("dbFlux_DB_APP_PWD")) {
        context.secrets.store(getWorkspaceRootPath() + "|dbFlux_DB_APP_PWD", context.workspaceState.get("dbFlux_DB_APP_PWD")!);
        context.workspaceState.update("dbFlux_DB_APP_PWD", undefined);
        LoggingService.logInfo(`Migration of old Password storage to the new VSCode SecretAPI successfully done`);
      }


    } else {
      const applyFileName = join(workspace.workspaceFolders[0].uri.fsPath, "apply.env");
      const buildFileName = join(workspace.workspaceFolders[0].uri.fsPath, "build.env");

      // apply.env may hold schema passwords and must never be committed
      void ensureApplyEnvIgnored(workspace.workspaceFolders[0].uri.fsPath);

      myStatusBarItem.tooltip = `dbFlux: configuration found (${basename(buildFileName)}/${basename(applyFileName)})`;

      // Command to open build and applyFiles
      context.subscriptions.push(commands.registerCommand('dbFlux.showConfig', () => showConfig(applyFileName, buildFileName)));
    }

    // just show the item
    myStatusBarItem.show();
    context.subscriptions.push(myStatusBarItem);

    // ============= COMMANDS =============


    LoggingService.logDebug('Registering many Commands ...');


    // Add Command: Create an Object by Wizard => Choose a folder and name your file
    context.subscriptions.push(commands.registerCommand('dbFlux.createObjectWizard', async () => createObjectWizard()));

    // Add Command: Create a Snippet for Specific Object Type
    context.subscriptions.push(commands.registerCommand('dbFlux.createObjectTypeSnippet', async () => createObjectTypeSnippetWizard()));

    // Add Command: Create a table DDL File => Choose Table from table folder
    context.subscriptions.push(commands.registerCommand('dbFlux.createTableDDL', async () => createTableDDL()));

    // Add Command to call a snippet when File is opened
    context.subscriptions.push( workspace.onDidOpenTextDocument((document) => callSnippet(workspace.workspaceFolders![0].uri.fsPath, document)));


    // Compile
    context.subscriptions.push(registerCompileFileCommand(projectInfos, context));
    context.subscriptions.push(registerCompileFileCommand(projectInfos, context, 'dbFlux.runTriggerForCurrentFile'));

    // Export APEX
    context.subscriptions.push(registerExportAPEXCommand(projectInfos, context));
    context.subscriptions.push(registerExportAPEXPluginCommand(projectInfos, context));

    // Set Schema Password
    context.subscriptions.push(registerSetSchemaPassword(projectInfos, context));

    // Export DBSchema
    context.subscriptions.push(registerExportDBSchemaCommand(projectInfos, context));

    // Export DBObject
    context.subscriptions.push(registerExportDBObjectCommand(projectInfos, context));

    // Export APEX Static Files
    context.subscriptions.push(registerExportStaticFilesCommand(projectInfos, context));
    context.subscriptions.push(registerExportPluginFilesCommand(projectInfos, context));

    // Export one APEX Static File
    context.subscriptions.push(registerExportCurrentStaticFileCommand(projectInfos, context));
    context.subscriptions.push(registerExportCurrentPluginFileCommand(projectInfos, context));

    // Remove current APEX Static File
    context.subscriptions.push(registerRemoveCurrentStaticFileCommand(projectInfos, context));

    // Enable FLEX Mode
    context.subscriptions.push(registerEnableFlexModeCommand(projectInfos, context));

    // Add APEX App
    context.subscriptions.push(registerAddApplicationCommand(projectInfos, context));

    // Add APEX Applictaion Plugin
    context.subscriptions.push(registerAddApplicationPluginCommand(projectInfos));

    // Add Workspace Folder
    context.subscriptions.push(registerAddWorkspaceCommand(projectInfos));

    // Add Schema Folder
    context.subscriptions.push(registerAddSchemaCommand(projectInfos, context));

    // Add static app folder
    context.subscriptions.push(registerAddStaticApplicationFolderCommand(projectInfos, context));

    // Add report type folder
    context.subscriptions.push(registerAddReportTypeFolderCommand());

    // Add hook file
    context.subscriptions.push(registerAddHookFileCommand());

    // Add Custom Trigger Run Definition
    context.subscriptions.push(registerAddCustomtriggerRunCommand(context));

    // Add REST Modul
    context.subscriptions.push(registerAddRESTModuleCommand(projectInfos));

    // Reveal Item
    context.subscriptions.push(commands.registerCommand('dbFlux.gotoToFolder', async () => revealItemWizard()));


    // Export REST
    context.subscriptions.push(registerExportRESTCommand(projectInfos, context));


    // run tests on selected Schemas
    context.subscriptions.push(registerExecuteTestsTaskCommand(projectInfos, context));


    // run test against current package
    context.subscriptions.push(registerExecuteTestPackageCommand(projectInfos, context));
    context.subscriptions.push(registerExecuteTestPackageCommandWithCodeCoverage(projectInfos, context));

    // RUN SQLplus or SQLcl
    context.subscriptions.push(registerRunSQLcli(projectInfos, "dbFlux.run.SQLcl", "sql", context));
    context.subscriptions.push(registerRunSQLcli(projectInfos, "dbFlux.run.SQLplus", "sqlplus", context));

    // Reset Password
    context.subscriptions.push(registerResetPasswordCommand());


    // compile selected Schemas
    context.subscriptions.push(registerCompileSchemasCommand(projectInfos, context));

    // Separate parts of a file, when reference with something like that: -- File: xx/yy/ff.sql
    // So split content by "-- File: " and write to path underneath db/schema
    context.subscriptions.push(registerSplitToFilesCommand(projectInfos));

    // Join from Files (read them and put content after marker "-- File: ")
    context.subscriptions.push(registerJoinFromFilesCommand(projectInfos));

    // Reverse build splitted File
    context.subscriptions.push(registerReverseBuildFromFilesCommand(projectInfos));

    // Open SpecOrBody
    context.subscriptions.push(registerOpenSpecOrBody());
    context.subscriptions.push(registerCopySelectionWithFilenameToClipBoard());

    // Convert current project to dbFlow project
    context.subscriptions.push(registerConvert2dbFLow(projectInfos, "dbFlux.convert.to.dbFlow"));

    if (ConfigurationManager.isDBLockEnabled()) {
      LoggingService.logInfo('DBLock is enabled');

      // dbLock FileDecodations
      const decoProvider = new ViewFileDecorationProvider(context);

      //create a local tree view and register it in vscode
      const tree = new DBLockTreeView(decoProvider);
      context.subscriptions.push(window.registerTreeDataProvider('dbflux.dblock.treeview', tree));

      context.subscriptions.push(decoProvider);
      setTimeout(() => {
        LoggingService.logDebug('fetching data ...');
        tree.refresh();
        // decoProvider.refreshCache();
      }, 100);

      context.subscriptions.push(registerLockCurrentFileCommand(projectInfos, decoProvider));
      context.subscriptions.push(registerUnLockCurrentFileCommand(projectInfos, decoProvider));
      context.subscriptions.push(registerRefreshLockedFiles());

    }


    context.subscriptions.push(registerAddFeatureSet("dbFlux.addFeatureSet", context));
    context.subscriptions.push(registerSyncFeatureSet("dbFlux.syncFeatureSet", context));

    // context.subscriptions.push(languages.registerCompletionItemProvider('plsql', new PlsqlCompletionItemProvider(), '.'));
    // context.subscriptions.push(languages.registerCompletionItemProvider({language: 'plsql'}, new ApplicationItemsCompletitionProvider(), 'P', 'p'));

    LoggingService.logDebug('Building Structure Viewer');

    //create a local tree view and register it in vscode
    const tree = new DBFluxTableDetails(context);

    context.subscriptions.push(commands.registerCommand('dbflux.showTableDetails.treeview.add_item', async () => showTableDetailsWizard(context, tree, false)));
    context.subscriptions.push(commands.registerCommand('dbflux.showTableDetails.treeview.add_item_context', async () => showTableDetailsWizard(context, tree, true)));

    context.subscriptions.push(commands.registerCommand('dbflux.showTableDetails.addColumnSnippet', async () => addColumnSnippet()));



    // Execute Something when task endet
    tasks.onDidEndTask((e) => {
      const task = e.execution.task;

      if (task.definition.type === "dbFlux"){

        LoggingService.logInfo(`Task: ${task.name} is done`);
        switch (task.name) {
          case "executeTests" : {
            openTestResult(context);
            break;
          }
          case "executeTestPackage" : {
            openTestResult(context);
            break;
          }
          case "executeTestPackageWithCodeCoverage" : {
            openCoverageResult(context);
            break;
          }
          case "convert2dbFlow" : {
            rmDBFluxConfig(context);
            showInformationProgress(`dbFlux Mode is now: 'dbFlow'`);
            break;
          }
          // case "compileFile" : {
          //   lockFileByRest(task, projectInfos, decoProvider);
          //   break;
          // }
        }

      }

    }, undefined, context.subscriptions);

    context.subscriptions.push(workspace.onDidChangeConfiguration( ( event ) => {
      if ( event.affectsConfiguration( 'dbFlux.mapping.dbFolder' ) ) {
        updateContext(window.activeTextEditor);
        if (!existsSync(join(workspace.workspaceFolders![0].uri.fsPath, ConfigurationManager.getDBFolderName()))){
          window.setStatusBarMessage(`dbFlux: Databasefolder: ${ConfigurationManager.getDBFolderName()} does not exists! Change workspace settings ...`, 3000);
        } else {
          window.setStatusBarMessage(`dbFlux: Databasefolder: ${ConfigurationManager.getDBFolderName()} exists`, 2000);
          window.showInformationMessage('dbFlux: You have to reload the workspace', "Reload Extension").then((setting)=>{
            if (setting) {
              commands.executeCommand( 'dbFlux.reloadExtension');
            }
          });
        }
      }
    }));

    if (!existsSync(join(workspace.workspaceFolders[0].uri.fsPath, ConfigurationManager.getDBFolderName()))){
      const msg = `dbFlux: Databasefolder: ${ConfigurationManager.getDBFolderName()} does not exists! Change workspace settings and reload.`;
      window.setStatusBarMessage(`dbFlux: Databasefolder: ${ConfigurationManager.getDBFolderName()} does not exists! Change workspace settings ...`);

      window.showErrorMessage(msg, "Open Settings").then(()=>{
        commands.executeCommand( 'workbench.action.openWorkspaceSettings', 'dbFlux.mapping.dbFolder' );
      });
    }

    LoggingService.logInfo('dbFlux initialized');
  } else {
    LoggingService.logInfo("dbFlux not configured. Context inDbFlowProject set to false");

    commands.executeCommand("setContext", "inDbFlowProject", false);
    return;
  }

}


// this method is called when your extension is deactivated
export function deactivate() {}
