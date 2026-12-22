import { commands, Disposable, ExtensionContext, languages, Uri, ViewColumn, window, workspace } from "vscode";
import { LoggingService } from "./LoggingService";
import { getWorkspaceRootPath, showInformationProgress } from "./utilities";


interface ICustomTriggerRuns {
  triggeringExpression: string,
  runFile:             string
  runFileParameters:   string[];
}

interface ICustomTriggerCalls {
  triggeringExpression: string,
  runMethod:           string,
  runMethodTargetFile: string
}

export class ConfigurationManager {

  static dbFlux:string = "dbFlux";
  static fileSeparation:string = "-- File: ";
  static folderName:string = ConfigurationManager.getDBFolderName();

  static get<T>(confPath:string):T {
    const myValue:T | undefined = workspace.getConfiguration(ConfigurationManager.dbFlux).get(confPath);
    const myDefault = workspace.getConfiguration(ConfigurationManager.dbFlux).inspect(confPath)?.defaultValue;

    return (myValue === undefined ? <T>myDefault : myValue);
  }

  static getCreateAndUploadJavaScriptMinifiedVersion():boolean {
    return this.get<boolean>("javaScriptModification.createAndUploadJavascriptMinifiedVersion");
  }

  static getCreateAndUploadJavaScriptSourceMap():boolean {
    return this.get<boolean>("javaScriptModification.createAndUploadJavascriptSourceMap");
  }

  static getCreateAndUploadCSSMinifiedVersion():boolean {
    return this.get<boolean>("cssModification.createAndUploadCSSMinifiedVersion");
  }

  static getCliToUseForCompilation():string {
    const cli = this.get<string>("cliToUseForCompilation");
    return (cli === "SQL*Plus" ? "sqlplus" : "sql");
  }


  static getShowWarningMessages():boolean {
    return this.get<boolean>("showWarningMessages.AfterCompilation");
  }

  static getUseSQLplusSPERRORLOGTable():boolean {
    return this.get<boolean>("configCLI.UseSQLplusSPERRORLOGTable");
  }

  static getFocusProblemPanelWhenExists():boolean {
    return this.get<boolean>("showWarningMessages.FocusProblemPanelWhenExists");
  }

  static getWarningsToExclude():string[] {
    return this.get<string[]>("showWarningMessages.AfterCompilationExcludingFollowingCodes");
  }

  static getKnownSQLFileExtensions():string[] {
    return this.get<string[]>("extensionsWhichShouldBeHandeldBySqlCli");
  }

  static getCustomTriggerRuns():ICustomTriggerRuns[] {
    return this.get<ICustomTriggerRuns[]>("customTriggerRuns");
  }

  static getCustomTriggerCalls():ICustomTriggerCalls[] {
    return this.get<ICustomTriggerCalls[]>("customTriggerCalls");
  }

  static getShowWarningsAndErrorsWithColoredOutput(): boolean {
    return this.get<boolean>("showWarningMessages.showWarningsAndErrorsWithColoredOutput");
  }

  static isDBLockEnabled(): boolean {
    return this.get<boolean>("dbLock.RestAPIEnabled");
  }

  static getDBLockRESTUrl(): string {
    return this.get<string>("dbLock.RestAPIUrl");
  }

  static getDBLockMandantToken(): string {
    return this.get<string>("dbLock.RestAPIToken");
  }

  static getRestCompileConnectTimeout(): number {
    return this.get<number>("restCompile.connectTimeout");
  }

  static getRestCompileTokenMaxTime(): number {
    return this.get<number>("restCompile.tokenMaxTime");
  }

  static getRestCompileCompileMaxTime(): number {
    return this.get<number>("restCompile.compileMaxTime");
  }

  static getRestCompileExportMaxTime(): number {
    return this.get<number>("restCompile.exportMaxTime");
  }

  static getTestOutputFormat(): string {
    return this.get<string>("test.Output.Format");
  }

  static getDragSelectionWith(): string {
    return this.get<string>("showTableDetails.DragSelectionWith");
  }

  static getAppExportOptions(): string {
    return this.get<string>("exportApplications.AppendFollowingOptionString");
  }

  static getDBFolderName(): string {
    return this.get<string>("mapping.dbFolder");
  }

  static getGrantsOfViewsAndSourcesAtObject(): string {
    return this.get<string>("exportSchema.grantsOfViewsAndSourcesAtObject");
  }
}

export function showConfig(applyFileName:string, buildFileName:string){
    workspace.openTextDocument(Uri.file(applyFileName)).then(doc => {
      window.showTextDocument(doc, {preview: false});
    });

    workspace.openTextDocument(Uri.file(buildFileName)).then(doc => {
      window.showTextDocument(doc, {preview: false, viewColumn: ViewColumn.Beside});
    });
}

export function removeDBFluxConfig(context:ExtensionContext){

  window.showInformationMessage("Do you realy want to remove you dbFlux configuration?", ... ["Yes", "No"])
    .then((answer) => {
      if (answer === "Yes") {

        rmDBFluxConfig(context);
        showInformationProgress(`Configuration successfully removed`);
      }
    });


}

export async function rmDBFluxConfig(context:ExtensionContext) {
  // Run function
  LoggingService.logInfo("Removing Configuration", true);

  context.workspaceState.update("dbFlux_mode", undefined);
  context.workspaceState.update("dbFlux_DB_TNS", undefined);
  context.workspaceState.update("dbFlux_DB_APP_USER", undefined);
  await context.secrets.delete(getWorkspaceRootPath()+"|dbFlux_DB_APP_PWD");
  context.workspaceState.update("dbFlux_DB_ADMIN_USER", undefined);

  context.workspaceState.update("dbFlux_PROJECT", undefined);
  context.workspaceState.update("dbFlux_WORKSPACE", undefined);
  context.workspaceState.update("dbFlux_DATA_SCHEMA", undefined);
  context.workspaceState.update("dbFlux_LOGIC_SCHEMA", undefined);
  context.workspaceState.update("dbFlux_APP_SCHEMA", undefined);
  // FIXME: Hier müssen auch die anderen PWDs raus
  await commands.executeCommand("dbFlux.reloadExtension");
}

// the diagnostics listener of the last compile that has not fired yet
let pendingProblemListener: Disposable | undefined;

// Focuses the problem panel when the compile reports diagnostics for the active file.
// The listener is disposed when it fires, after timeoutMs, or when the next compile starts waiting.
export function focusProblemPanel(timeoutMs: number = 2 * 60 * 1000) {
  pendingProblemListener?.dispose();
  pendingProblemListener = undefined;

  if (ConfigurationManager.getFocusProblemPanelWhenExists()) {
    const listener = languages.onDidChangeDiagnostics(event => {
      const myUri = window.activeTextEditor?.document.uri;
      if (myUri) {
        const matched = event.uris.some(euri => euri.path === myUri.path);
        const diagnostics = languages.getDiagnostics(myUri);
        if (matched && diagnostics && diagnostics.length > 0) {
          commands.executeCommand("workbench.action.problems.focus");
          stopWaiting.dispose();
        }
      }
    });

    const timer = setTimeout(() => stopWaiting.dispose(), timeoutMs);
    let disposed = false;
    const stopWaiting = new Disposable(() => {
      if (!disposed) {
        disposed = true;
        clearTimeout(timer);
        listener.dispose();
        if (pendingProblemListener === stopWaiting) {
          pendingProblemListener = undefined;
        }
      }
    });
    pendingProblemListener = stopWaiting;
  }
}