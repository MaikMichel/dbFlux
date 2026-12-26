
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { window, ExtensionContext, Uri, workspace, commands } from 'vscode';
import { createDirectoryPath, getWorkspaceRootPath, showInformationProgress } from '../helper/utilities';
import * as path from "path";

import * as fs from "fs-extra";
import * as os from "os";
import * as Handlebars from "handlebars";
import { getDBFlowMode, IProjectInfos } from '../provider/AbstractBashTaskProvider';
import { existsSync, mkdirSync, readdirSync, renameSync } from 'fs';
import { CompileTaskStore } from '../stores/CompileTaskStore';
import { ConfigurationManager } from '../helper/ConfigurationManager';
import { refuseCommand, refuseInRestMode } from '../helper/ModeGuard';
import { stripNumericPrefix } from '../helper/SchemaFolder';



// read .env file & convert to array
const readEnvVars = (file:string) => {
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, "utf-8").split(/\r?\n/);
  } else {
    return [];
  }
};

/**
 * Finds the key in .env files and returns the corresponding value
 *
 * @param {string} key Key to find
 * @returns {string|null} Value of the key
 */
export const getEnvValue = (file: string, key: string): string | null => {
  // find the line that contains the key (exact match)
  const matchedLine = readEnvVars(file).find((line) => line.split("=")[0] === key);
  // split the line (delimiter is '=') and return the item at index 2
  return matchedLine !== undefined ? matchedLine.split("=")[1].replace(new RegExp('"', 'g'), "") : null;
};

/**
 * Updates value for existing key or creates a new key=value line
 *
 * @param {string} key Key to update/insert
 * @param {string} value Value to update/insert
 */
export const setEnvValue = (file: string, key: string, value: string) => {
  const envVars = readEnvVars(file);
  const targetLine = envVars.find((line) => line.split("=")[0] === key);

  if (targetLine !== undefined) {
    // update existing line
    const targetLineIndex = envVars.indexOf(targetLine);
    // replace the key/value with the new value
    envVars.splice(targetLineIndex, 1, `${key}=${value}`);
  } else {
    // create new key value
    envVars.push(`${key}=${value}`);
  }
  // write everything back to the file system
  fs.writeFileSync(file, envVars.join(os.EOL));
};

const setLine = (file: string, content: string) => {
  const lines = readEnvVars(file);
  const targetLine = lines.find((line) => line === content);
  if (targetLine !== undefined) {
    // update existing line
    const targetLineIndex = lines.indexOf(targetLine);
    lines.splice(targetLineIndex, 1, `${content}`);
  } else {
    // create new line
    lines.push(`${content}`);
  }
  // write everything back to the file system
  fs.writeFileSync(file, lines.join(os.EOL));
};

export const dbFolderDef = [{
  ".hooks": {
    pre: "",
    post: ""
  },
  "constraints": {
    "checks": "",
    "foreigns": "",
    "primaries": "",
    "uniques": ""
  },
  "contexts": "",
  "ddl": {
    "init": "",
    "patch": {
      "post": "",
      "pre": ""
    },
  },
  "dml": {
    "base": "",
    "init": "",
    "patch": {
      "post": "",
      "pre": ""
    },
  },
  "indexes": {
    "defaults": "",
    "primaries": "",
    "uniques": ""
  },
  "jobs": "",
  "policies": "",
  "sequences": "",
  "sources": {
    "functions": "",
    "packages": "",
    "procedures": "",
    "triggers": "",
    "types": "",
  },
  "views": "",
  "mviews": "",
  "tables": {

    "tables_ddl": ""
  },
  "tests": {
    "packages": ""
  },
  "synonyms": {
      "private": "",
      "public": ""
    },
}];

export const restFolderDef = [{
  "access": {
    mapping: "",
    roles: "",
    privileges: ""
  },
  "modules": ""
}];


export type ProjectFolderType = "SingleSchema" | "MultiSchema" | "FlexSchema";

export interface IProjectFolderOptions {
  projectName: string;
  projectType: ProjectFolderType;
  restMode?: boolean;
  /** Overrides the schema folder names derived from projectName (e.g. when configured explicitly) */
  appSchema?: string;
  dataSchema?: string;
  logicSchema?: string;
}

export interface ISetupScriptOptions {
  projectType: ProjectFolderType;
  /** SINGLE: the schema owner, otherwise the proxy user of the schemas */
  dbAppUser: string;
  dbAppPwd: string;
  /** MULTI: data, logic, app */
  schemas: string[];
  /** Without a name no workspace scripts are written */
  workspace: string;
}

/**
 * Why no setup scripts can be written with these settings, undefined if they can.
 * The names end up in "drop user" statements and in file names, so only plain ones are taken.
 */
export function setupScriptsProblem(options: ISetupScriptOptions): string | undefined {
  if (!options.dbAppUser || !options.dbAppPwd) {
    return "the app user and its password are needed";
  }
  const users = [options.dbAppUser, ...options.schemas].map(name => stripNumericPrefix(name).toLowerCase());
  if (users.some(name => !/^[a-z][a-z0-9_$#]*$/.test(name)) || !/^[\w-]*$/.test(options.workspace)) {
    return "a user, schema or workspace name has characters that are not allowed";
  }
  if (new Set(users).size !== users.length) {
    return "the app user and the schemas must have different names";
  }
  return undefined;
}

/**
 * Writes the scripts that create the database users and the APEX workspace to _setup, and install.sql
 * that runs them all. Needs the folders of createProjectFolders. Returns the path of install.sql.
 */
export function writeSetupScripts(options: ISetupScriptOptions): string {
  const setupFolder = `${ConfigurationManager.getDBFolderName()}/_setup`;
  const single = options.projectType === "SingleSchema";
  const appUser = options.dbAppUser.toLowerCase();

  // the script of the app user holds its password: ignored by git before it is written
  const gitIgnore = path.join(getWorkspaceRootPath(), ".gitignore");
  setLine(gitIgnore, `${setupFolder}/users/${single ? "01" : "00"}_create_${appUser}.sql`);

  const files = [single
    ? writeSingleUserCreationScript(appUser, options.dbAppPwd)
    : writeProxyUserCreationScript(appUser, options.dbAppPwd)];
  options.schemas.forEach((schema, index) => files.push(writeUserCreationScript(index, schema, appUser)));

  // FLEX has no schema yet: Add Schema and Add Workspace write their scripts
  const workspaceSchema = single ? appUser : options.schemas[options.schemas.length - 1];
  if (options.workspace && workspaceSchema) {
    files.push(writeCreateWorkspaceScript(options.workspace, stripNumericPrefix(workspaceSchema)));
    files.push(writeCreateWorkspaceAdminScript(options.workspace, "wsadmin", stripNumericPrefix(workspaceSchema)));
  }

  const installFile = `${setupFolder}/install.sql`;
  writeInstallSQLFile(files, installFile);
  return installFile;
}

/**
 * Checks if the file tree of a dbFlux project already exists.
 * The `db` folder is the marker, because it is created by every project type.
 */
export function hasProjectStructure(rootPath: string): boolean {
  return existsSync(path.join(rootPath, ConfigurationManager.getDBFolderName()));
}

/**
 * Creates the folder structure of a project below rootPath. Existing folders are left untouched.
 */
export function createProjectFolders(rootPath: string, options: IProjectFolderOptions) {
  const schemaDef: any = dbFolderDef;
  const projectType = options.restMode ? "SingleSchema" : options.projectType; // REST forces SingleSchema

  const dataSchema = options.dataSchema || options.projectName + "_data";
  const logicSchema = options.logicSchema || options.projectName + "_logic";
  const appSchema = options.appSchema || options.projectName + ((projectType !== "SingleSchema") ? "_app" : "");

  const dbFolder = ConfigurationManager.getDBFolderName();
  const folderDef: any = {
    ".hooks": {
      pre: "",
      post: ""
    },
    "apex": "",
    [dbFolder]: {
      ".hooks": {
        pre: "",
        post: ""
      },
      ["_setup"]: options.restMode
        ? { "rest-compile": "" }
        : { users: "", workspaces: "" },
      [dataSchema]: schemaDef,
      [logicSchema]: schemaDef,
      [appSchema]: schemaDef,
    },
    "reports": "",
    "rest": {
      "access": {
        mapping: "",
        roles: "",
        privileges: ""
      },
      "modules": ""
    },
    "static": ""
  };

  if (projectType === "SingleSchema") {
    delete folderDef[dbFolder][dataSchema];
    delete folderDef[dbFolder][logicSchema];
  } else if (projectType === "FlexSchema") {
    delete folderDef[dbFolder][dataSchema];
    delete folderDef[dbFolder][logicSchema];
    delete folderDef[dbFolder][appSchema];

    folderDef.rest = "";
  }

  createDirectoryPath(folderDef, "/", rootPath);
}

// @ with the path from the project root, where dbFlux starts the client. @@ with a folder in the name is no
// alternative: sqlplus takes it from the current folder, SQLcl from the folder of install.sql.
function writeInstallSQLFile(files: string[], installFile: string) {
  const content = files.map(file => `@${file}\n`).join("");
  fs.writeFileSync(path.join(getWorkspaceRootPath(), installFile), content);
}

// noEscape: the templates are SQL, the HTML escaping of Handlebars would change a password like a&b
function renderSqlTemplate(templateName: string, values: Record<string, string>): string {
  const file = path.resolve(__dirname, "..", "..", "dist", "templates", templateName);
  return Handlebars.compile(fs.readFileSync(file, "utf8"), { noEscape: true })(values);
}

export function writeCreateWorkspaceAdminScript(workspaceName:string, workspaceAdminName:string, primaryWorkspaceSchema:string):string {
  {
    const relativeFile = `${ConfigurationManager.getDBFolderName()}/_setup/workspaces/${workspaceName}/create_01_user_${workspaceAdminName}.sql`;
    const userFile = path.resolve(workspace.workspaceFolders![0].uri.fsPath, relativeFile);
        const content = {
      "app_schema": primaryWorkspaceSchema,
      "workspace": workspaceName,
      "user_name": workspaceAdminName,
    };

    fs.writeFileSync(userFile, renderSqlTemplate("create_workspace_user.tmpl.sql", content));

    return relativeFile;
  }
}

export function writeCreateWorkspaceScript(workspaceName:string, primaryWorkspaceSchema:string):string {
  const relativePath = `${ConfigurationManager.getDBFolderName()}/_setup/workspaces/${workspaceName}`;
  const wsPath = path.resolve(workspace.workspaceFolders![0].uri.fsPath, relativePath);

  // create folder
  if (!existsSync(wsPath)) {
    mkdirSync(wsPath, { recursive: true });
    commands.executeCommand('revealInExplorer', Uri.file(wsPath));
  }

  // Create script
  {
    const relativeFile = `${relativePath}/create_00_workspace.sql`;
    const workspaceFile = path.resolve(workspace.workspaceFolders![0].uri.fsPath, relativeFile);
        const content = {
      "app_schema": primaryWorkspaceSchema,
      "workspace": workspaceName
    };

    fs.writeFileSync(workspaceFile, renderSqlTemplate("create_workspace.tmpl.sql", content));
    return relativeFile;
  }
}

function writeProxyUserCreationScript(proxyUser: string, proxyPassword: string): string {
  const relativeFile = `${ConfigurationManager.getDBFolderName()}/_setup/users/00_create_${proxyUser}.sql`;
  fs.writeFileSync(path.join(getWorkspaceRootPath(), relativeFile),
    renderSqlTemplate("user_proxy.tmpl.sql", { "proxy_user": proxyUser, "db_app_pwd": proxyPassword }));
  return relativeFile;
}

function writeSingleUserCreationScript(user: string, password: string): string {
  const relativeFile = `${ConfigurationManager.getDBFolderName()}/_setup/users/01_create_${user}.sql`;
  fs.writeFileSync(path.join(getWorkspaceRootPath(), relativeFile),
    renderSqlTemplate("user_single_app.tmpl.sql", { "data_schema": user, "db_app_pwd": password }));
  return relativeFile;
}

export function writeUserCreationScript(index: number, schema: string, proxyUser: string) {
  let idx = index+1;

  // when addionally add schema, this will be -1
  if (index === -1) {
    idx = fs.readdirSync(path.resolve(workspace.workspaceFolders![0].uri.fsPath, `${ConfigurationManager.getDBFolderName()}/_setup/users`)).length;
  }

  const relativeFile = `${ConfigurationManager.getDBFolderName()}/_setup/users/0${idx}_create_${schema}.sql`;
  const schemaUser = path.resolve(workspace.workspaceFolders![0].uri.fsPath, relativeFile);
    const content = {
    // the folder may be numbered (03_logic), the schema is not
    "data_schema": stripNumericPrefix(schema),
    "proxy_user": proxyUser,
  };

  fs.writeFileSync(schemaUser, renderSqlTemplate("user_default.tmpl.sql", content));
  return relativeFile;
}

export async function enableFlexMode(context: ExtensionContext, projectInfos:IProjectInfos) {
  const mode = getDBFlowMode(context);

  window.showInformationMessage("Do you realy want to enable FlexMode? This is not revertable!", ... ["Yes", "No"])
    .then(async (answer) => {
      if (answer === "Yes") {
          const wsName = projectInfos.workspace?projectInfos.workspace:projectInfos.projectName!;
          const wsRoot = getWorkspaceRootPath();

          const schema = projectInfos.appSchema.toLowerCase();
          // apex/ and static/ move to <folder>/<schema>/<workspace>, rest/ to rest/<schema>;
          // a folder the project does not have is skipped, a missing one must not stop the others half-way
          const moves = [
            { folder: 'apex',   temp: 'tempa_' + wsName, target: path.join('apex', schema, wsName) },
            { folder: 'static', temp: 'temps_' + wsName, target: path.join('static', schema, wsName) },
            { folder: 'rest',   temp: 'tempr_' + wsName, target: path.join('rest', schema) },
          ].filter(move => existsSync(path.join(wsRoot, move.folder)));

          // temp store
          for (const move of moves) {
            renameSync(path.join(wsRoot, move.folder), path.join(wsRoot, move.temp));
          }

          // create schemafolders inside apex, rest and static
          mkdirSync(path.join(wsRoot, 'apex', schema), {recursive:true});
          mkdirSync(path.join(wsRoot, 'rest'), {recursive:true});
          mkdirSync(path.join(wsRoot, 'static', schema), {recursive:true});

          // restore
          for (const move of moves) {
            renameSync(path.join(wsRoot, move.temp), path.join(wsRoot, move.target));
          }


          if (mode === "dbFlow"){
            const file = path.join(wsRoot, "build.env");
            setEnvValue(file, "PROJECT_MODE", "FLEX");
          } else if (mode === "dbFlux"){
            context.workspaceState.update("dbFlux_PROJECT_MODE", "FLEX");
          }

          showInformationProgress("Your Project is now in FlexMode!");
          commands.executeCommand("dbFlux.reloadExtension");
        }
      });
}

export function getFilesForInstallSQL() {
  const rootPath = workspace.workspaceFolders![0].uri.fsPath;
  const files:string[] = [];
  const getFiles = (source: string) =>
          readdirSync(path.join(rootPath, source), { withFileTypes: true })
          .filter((dirent) => {
            return dirent.isFile() && dirent.name.endsWith(".sql");
          })
          .map((dirent) => path.join(source, dirent.name).replace(/\\/g, '/'));

  const getFolders = (source: string) =>
          readdirSync(path.join(rootPath, source), { withFileTypes: true })
          .filter((dirent) => {
            return dirent.isDirectory();
          })
          .map((dirent) =>  dirent.name);

  const getWorkspacesFiles = (source: string):string[] => {
    const folders:string[] = [];
    getFolders(source).forEach(folder => {
      folders.push(... getFiles(source + "/" + folder));
    });
    return folders;
  };

  files.push (... getFiles(`${ConfigurationManager.getDBFolderName()}/_setup/users`));
  files.push (... getWorkspacesFiles(`${ConfigurationManager.getDBFolderName()}/_setup/workspaces`));

  return files;
}

export function rewriteInstall() {
  {
    const installFile = `${ConfigurationManager.getDBFolderName()}/_setup/install.sql`;
    if (existsSync(path.join(getWorkspaceRootPath(), installFile))) {
      writeInstallSQLFile(getFilesForInstallSQL(), installFile);
    }

  }
}

export function registerEnableFlexModeCommand(projectInfos: IProjectInfos, context: ExtensionContext) {
  return commands.registerCommand("dbFlux.enableFlexMode", async () => {
    // REST supports only SINGLE projects
    if (refuseInRestMode(projectInfos, "FlexMode")) {
      return;
    }
    if (!projectInfos.isFlexMode) {
      enableFlexMode(context, projectInfos);
    } else {
      window.showErrorMessage('dbFlux: FlexMode allready set!');
    }
  });
}

export function registerResetPasswordCommand(context: ExtensionContext) {
  return commands.registerCommand("dbFlux.resetPassword", async () => {
    // a dbFlux project keeps its passwords as secrets, there is no session password to reset;
    // the enablement "!isDBFluxMode" hides the command, but keybindings and executeCommand bypass it
    if (refuseCommand(getDBFlowMode(context) === "dbFlux", "Reset password", "a dbFlux project")) {
      return;
    }
    CompileTaskStore.getInstance().appPwd = undefined;
    CompileTaskStore.getInstance().adminPwd = undefined;
    showInformationProgress("dbFlux: Password succefully reset");
  });
}