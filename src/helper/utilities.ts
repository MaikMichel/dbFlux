import * as path from "path";
import * as vscode from "vscode";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "fs";
import { platform } from "os";
import { exec } from "child_process";
import { LoggingService } from "./LoggingService";
import { ConfigurationManager } from "./ConfigurationManager";
import { getDBFlowMode, IProjectInfos } from "../provider/AbstractBashTaskProvider";
import { isTokenOnly } from "./RestSettings";
import { CompileTaskStore } from "../stores/CompileTaskStore";
import { ExtensionContext } from "vscode";

const isWindows = platform() === 'win32';

export interface KeyVal {
  key: string;
  value: string;
}

export function matchRuleShort(str:string, rule:string) {
  const escapeRegex = (str:string) => str.replace(/([.*+?^=!:${}()|[\]/\\])/g, "\\$1");
  return new RegExp("^" + rule.split("*").map(escapeRegex).join(".*") + "$").test(str);
}

export function getLastFolderFromFolderPath(sourcePath: string|undefined) {
  if (sourcePath === undefined) {
    return undefined;
  } else {
    const pathes = sourcePath.split(path.posix.sep);
    return pathes[pathes.length-1];
  }
}

export function getAllFoldersButNotTheLastFolder(sourcePath: string|undefined) {
  if (sourcePath === undefined) {
    return undefined;
  } else {
    const pathes = sourcePath.split(path.posix.sep);
    pathes.splice(-1);
    return pathes.join(path.posix.sep);
  }
}

export function getWorkspaceRootPath():string {
  let wsf = "";
  if (vscode.workspace.workspaceFolders !== undefined) {
    wsf = vscode.workspace.workspaceFolders[0].uri.fsPath.replace(/\\/g, '/');
    wsf = toUpperDriverLetter(wsf);
  }
  return wsf;
}

export function toUpperDriverLetter(wsf: string) {
  let filePath:string = wsf;
  if (isWindows && path.isAbsolute(filePath)) {
    filePath = ltrim(wsf, '/');
    const segments = filePath.split('/');
    const first = segments.shift()?.toUpperCase();
    filePath = first + '/' + segments.join('/');
  }
  return filePath;
}

export function ltrim (s:string, c:string) {
  if (c === "]") {c = "\\]";}
  if (c === "^") {c = "\\^";}
  if (c === "\\") {c = "\\\\";}
  return s.replace(new RegExp("^[" + c + "]+|[" + c + "]+$", "g"), "");
}

// strips every trailing character of the set c (rtrim(url, "/")); to remove a suffix use stripSuffix
export function rtrim (s:string, c:string) {
  if (s === undefined) {s = '\\s';}
  return s.replace(new RegExp("[" + c + "]*$"), '');
};

// removes suffix once from the end of s (stripSuffix("emp.sql", ".sql") -> "emp"); ignoreCase for file extensions typed by the user
export function stripSuffix(s: string, suffix: string, options: { ignoreCase?: boolean } = {}): string {
  const ends = options.ignoreCase ? s.toLowerCase().endsWith(suffix.toLowerCase()) : s.endsWith(suffix);
  return suffix.length > 0 && ends ? s.slice(0, -suffix.length) : s;
}

// The folders of a file in static/, plugin/ or apex/ from its application folder on: f<id>, [<PLUGIN>,] src, ...
// The place counts, not the names: a schema, workspace, plugin or subfolder may have any of them.
function getPartsFromAppFolder(sourceFile: string, isFlexMode: boolean): string[] {
  // FLEX: static/schema_name/workspace_name/f_with_app_id, otherwise static/f_with_app_id
  return getRelativePartsFromFile(sourceFile.replace(/\\/g, "/")).slice(isFlexMode ? 3 : 1);
}

export function getApplicationIdFromPath(sourceFile: string, isFlexMode: boolean): string {
  return getPartsFromAppFolder(sourceFile, isFlexMode)[0].substring(1);
}

export function getPluginIDFromPath(sourceFile: string, isFlexMode: boolean): string {
  return getPartsFromAppFolder(sourceFile, isFlexMode)[1];
}

// the path below src/
export function getTargetPathFromFileName(sourceFile: string, isPlugin: boolean, isFlexMode: boolean): string {
  return getPartsFromAppFolder(sourceFile, isFlexMode).slice(isPlugin ? 3 : 2).join("/");
}


export function getStaticReference(sourceFile: string, isFlexMode: boolean) {
  const isPlugin = sourceFile.startsWith("plugin/");

  const targetPath = getTargetPathFromFileName(sourceFile, isPlugin, isFlexMode);

  return (isPlugin?"#PLUGIN_FILES#":"#APP_FILES#") + targetPath.replace(".js.sql", "#MIN#.js").replace(".css.sql", "#MIN#.css").replace(".sql", "");
}

export function changeExtension(filename: string, extension: string): string {
  let ext: string = path.extname(filename);
  const root: string = filename.substring(0, filename.length - ext.length);

  ext = extension.startsWith('.') ? extension : extension.length > 0 ? `.${extension}` : '';
  return `${root}${ext}`;
}

export function groupByKey(array: any[], key: string | number) {
  return array
    .reduce((hash: { [x: string]: any; }, obj: { [x: string]: string | number; }) => {
      if(obj[key] === undefined) {
        return hash;
      } else {
        return Object.assign(hash, { [obj[key]]:( hash[obj[key]] || [] ).concat(obj)});
      }
    }, {});
}

export async function getActiveFileUri(context: vscode.ExtensionContext):Promise<vscode.Uri | undefined>{
  return vscode.Uri.file(await getWorkingFile(context));
}

export async function createDirectoryPath(path: any, fullPath: string, rootPaath: string) {
  if (path instanceof Array) {
    for (let i = 0; i < path.length; i++) {
      createDirectoryPath(path[i], fullPath, rootPaath);
    }
  } else if (path instanceof Object) {
    for (let i = 0; i < Object.keys(path).length; i++) {
      const objName = Object.keys(path)[i];

      createDirectoryPath(path[objName], fullPath + objName + "/", rootPaath);
    }
  } else {


    const makePath:string = rootPaath + fullPath + path;

    if (!existsSync(makePath)) {
      mkdirSync(makePath, { recursive: true });
    }
  }
}

export function getSubFolders(source:string):string[] {
  return readdirSync(path.join(vscode.workspace.workspaceFolders![0].uri.fsPath, source), { withFileTypes: true })
          .filter((dirent) => {
            return dirent.isDirectory();
          })
          .map((dirent) => dirent.name);
}


export async function getWorkingFile(context: vscode.ExtensionContext) {
  let fileName:string = vscode.window.activeTextEditor?.document.fileName.split(path.sep).join(path.posix.sep)!;
  LoggingService.logDebug(`fileName:string: ${fileName}`);
  if (fileName === undefined) {
    LoggingService.logDebug(`call copyFilePath`);
    const tmpClipboard = await vscode.env.clipboard.readText();
    await vscode.commands.executeCommand('workbench.action.focusSideBar');
    await vscode.commands.executeCommand('copyFilePath');
    fileName = await vscode.env.clipboard.readText();

    const fileParts = fileName.split('\n')[0].split(path.sep);
    if (fileParts[0].includes(":")) {
      fileParts[0] = fileParts[0].toLowerCase();
    }

    fileName = fileParts.join(path.posix.sep)!;
    await vscode.env.clipboard.writeText(tmpClipboard);
  }

  if (existsSync(fileName)) {
    LoggingService.logDebug(`fileName: ${fileName} exists`);
    context.globalState.update("lastFileName", fileName);
  } else {
    LoggingService.logDebug(`fileName: ${fileName} does not exist, reading globalState`);
    fileName = context.globalState.get("lastFileName") + "";
    LoggingService.logDebug(`fileName:globalstate: ${fileName}`);
  }
  return toUpperDriverLetter(fileName);
}

export function getRelativePartsFromFile(filePath:string):string[] {
  const wsRoot = getWorkspaceRootPath() + "/";
  const withoutRoot = toUpperDriverLetter(filePath).replace(wsRoot, "");
  const parts = withoutRoot.split("/");
  return parts;
}

export function getSchemaFromFile(filePath:string, isFlexMode:boolean):string {
  const parts:string[] = getRelativePartsFromFile(filePath);

  if (parts[0] === ConfigurationManager.getDBFolderName() && parts[1] !== "*") {
    return parts[1];
  } else if (parts[0] === "apex" && isFlexMode && parts[1] !== "*") {
    return parts[1];
  }

  throw new Error(`Unknown directory structur (getSchemaFromFile) first part is not '${ConfigurationManager.getDBFolderName()} != ${parts[0]}`);
}

export function getObjectTypePathFromFile(filePath:string):string {
  const parts:string[] = getRelativePartsFromFile(filePath);

  if (parts[0] === ConfigurationManager.getDBFolderName()) {
    parts.shift();
    parts.shift();
    parts.pop();

    if (parts.length > 1 && parts[1] === "tables_ddl") {
      parts.pop();
    }

    return parts.join('/');
  }

  throw new Error(`Unknown directory structur (getObjectTypePathFromFile) first part is not '${ConfigurationManager.getDBFolderName()} != ${parts[0]}`);

}

export function getObjectNameFromFile(filePath:string):string {
  const parts:string[] = getRelativePartsFromFile(filePath);

  if (parts[0] === ConfigurationManager.getDBFolderName()) {
    return path.basename(filePath);
  }
  LoggingService.logError(`Unknown directory structur (getObjectNameFromFile) first part is not '${ConfigurationManager.getDBFolderName()} != ${parts[0]}`);
  throw new Error(`Unknown directory structur (getObjectNameFromFile) first part is not '${ConfigurationManager.getDBFolderName()} != ${parts[0]}`);

}

export function compareVersions(versionA: string, versionB: string): number {
  const partsA = versionA.split('.').map(Number);
  const partsB = versionB.split('.').map(Number);

  for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
      const numA = partsA[i] || 0;
      const numB = partsB[i] || 0;

      if (numA < numB) {
          return -1;
      } else if (numA > numB) {
          return 1;
      }
  }

  return 0;
}

export const execShell = (cmd: string, statusText: string, relTargetFolder: string = "") =>
    new Promise<string>((resolve, reject) => {
      LoggingService.logInfo(statusText);
      exec(cmd, { cwd: path.join(getWorkspaceRootPath(), relTargetFolder) }, (err, out) => {

        if (err) {
          return reject(err);
        }
        return resolve(out);
      });

    });


export const isJSON = (content: string): boolean => {
    try {
      JSON.parse(content);

      return true;
    } catch (error) {
      return false;
    }
};

export const replaceKeysWithValues = (inputString: string, keyValues: KeyVal[]): string => {
  let resultString = inputString;

  keyValues.forEach(({ key, value }) => {
      resultString = resultString.replace(key, value);
  });

  return resultString;
};

export function toFlatPropertyMap(obj: object, keySeparator = '/') {
  const flattenRecursive = (obj: object, parentProperty?: string, propertyMap: Record<string, unknown> = {}) => {
    for(const [key, value] of Object.entries(obj)){
      const property = parentProperty ? `${parentProperty}${keySeparator}${key}` : key;
      if(value && typeof value === 'object'){
        flattenRecursive(value, property, propertyMap);
      } else {
        propertyMap[property] = value;
      }
    }
    return propertyMap;
  };
  return flattenRecursive(obj);
}

// Writes a new file. Returns false, and leaves the file as it is, when it already exists.
export function writeNewFile(file: string, content: string): boolean {
  try {
    writeFileSync(file, content, { flag: 'wx' });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return false;
    }
    throw error;
  }
}

export function warnUnchangedFiles(files: string[]): void {
  const names = files.map(file => path.basename(file)).join(' and ');
  vscode.window.showWarningMessage(`dbFlux: ${names} already ${files.length > 1 ? 'exist and were' : 'exists and was'} not changed`);
}

export function showInformationProgress(msg:string, timeoutms:number = 3000) {
  vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title:  msg,
    cancellable: false
  }, () => {

    // for(let i = 0; i <= 10; i++) {
    //   setTimeout(() => {
    //     progress.report({ increment: i*10 });
    //   }, Math.round(i * timeoutms / 10));
    // }
    const p = new Promise<void>(resolve => {
      setTimeout(() => {
        resolve();
      }, timeoutms);
    });

    return p;
  });
}




  // schema passwords are stored as dbFlux_<schema>_PWD, the schema is matched case-insensitive
  export function findSchemaPwdKey(dbPasses: { [key: string]: string } | undefined, schema: string): string | undefined {
    const wanted = `dbFlux_${schema}_PWD`.toLowerCase();
    return Object.keys(dbPasses ?? {}).find(key => key.toLowerCase() === wanted);
  }

  export function getPassword(pInfos: IProjectInfos, pTargetUser: string, useDefaultPW: boolean, context: ExtensionContext): string {
    // the client token is passed on its own, there is no Basic B64
    if (isTokenOnly(pInfos)) {
      return "";
    }

    let passWord;
    const dbFluxMode = getDBFlowMode(context);

    if (pInfos.dbAdminUser && pTargetUser.toLowerCase() === pInfos.dbAdminUser.toLowerCase()) {
      passWord = CompileTaskStore.getInstance().adminPwd!;
    } else if (["dbFlux", "dbFlow"].includes(dbFluxMode!) && findSchemaPwdKey(pInfos.dbPasses, pTargetUser) !== undefined){
      passWord = pInfos.dbPasses[findSchemaPwdKey(pInfos.dbPasses, pTargetUser)!];
    } else {
      if (useDefaultPW) {
        passWord = pInfos.dbAppPwd!;
      } else {
        passWord = CompileTaskStore.getInstance().appPwd || pInfos.dbAppPwd!;
      }
    }
    if (pInfos.dbConnMode === "REST") {
      // the API key comes from the stored credential, otherwise from the prompt
      passWord = pInfos.dbAppPwd || CompileTaskStore.getInstance().appPwd!;
    }
    return passWord;
  }