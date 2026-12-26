
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { QuickPickItem, window, ExtensionContext, Uri, workspace, commands, ViewColumn } from 'vscode';
import { createDirectoryPath, getWorkspaceRootPath, showInformationProgress } from '../helper/utilities';
import * as path from "path";

import * as fs from "fs-extra";
import * as os from "os";
import * as Handlebars from "handlebars";
import { getDBFlowMode, IProjectInfos } from '../provider/AbstractBashTaskProvider';
import { existsSync, mkdirSync, readdirSync, renameSync } from 'fs';
import { CompileTaskStore } from '../stores/CompileTaskStore';
import { MultiStepInput } from './InputFlowAction';
import { ConfigurationManager } from '../helper/ConfigurationManager';
import { refuseCommand, refuseInRestMode } from '../helper/ModeGuard';
import { installScriptFor, saveInstallScript } from '../helper/RestInstallScript';
import { REST_CREDENTIALS, RestCredentials, restUsesOauth } from '../helper/RestSettings';
import { stripNumericPrefix } from '../helper/SchemaFolder';
import { buildRestUrls, defaultOrdsAlias, ordsAliasError, splitRestUrls } from '../helper/RestUrls';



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


/**
 * A multi-step input using window.createQuickPick() and window.createInputBox().
 *
 * This first part uses the helper class `MultiStepInput` that wraps the API for the multi-step case.
 */
export async function initializeProjectWizard(context: ExtensionContext) {

  interface State {
    title: string;
    step: number;
    totalSteps: number;

    connectionMode: QuickPickItem;
    projectName: string;
    projectType: QuickPickItem;
    dbConnection: string;
    dbAdminUser: string;
    dbAppPwd: string;

    restPrerequisiteConfirmed?: boolean;
    restWorkspace: string;
    restAppSchema: string;
    restUrlPrefix: string;
    restOrdsAlias: string;
    restAppIdMap: string;
    restUsesOauth: string;
    restOauthBasicB64: string;
    restClientToken: string;

    createWorkspace: QuickPickItem;
    developerName: string;
    apexSchemaName: string;
  }

  async function collectInputs() {
    const state = {} as Partial<State>;
    state.projectName = "";
    if (workspace.workspaceFolders) {
      state.projectName   = context.workspaceState.get("dbFlux_PROJECT") || "";
      state.dbConnection  = context.workspaceState.get("dbFlux_DB_TNS") || "";
      state.dbAdminUser   = context.workspaceState.get("dbFlux_DB_ADMIN_USER") || "";
      state.apexSchemaName = context.workspaceState.get("dbFlux_APEX_USER") || "";
      state.restWorkspace = context.workspaceState.get("dbFlux_REST_WORKSPACE") || "";
      state.restAppSchema = context.workspaceState.get("dbFlux_REST_APP_SCHEMA") || "";
      state.restAppIdMap  = context.workspaceState.get("dbFlux_REST_APP_ID_MAP") || "";
      const { prefix, alias } = splitRestUrls({
        restSqlUrl:        context.workspaceState.get("dbFlux_REST_SQL_URL") || "",
        restOauthTokenUrl: context.workspaceState.get("dbFlux_REST_OAUTH_TOKEN_URL") || "",
      });
      state.restUrlPrefix = prefix;
      state.restOrdsAlias = alias;
    }

    if (state.projectName.length === 0) {
      state.projectName = getWorkspaceRootPath().split("/").pop();
    }

    await MultiStepInput.run(input => inputProjectName(input, state));
    return state as State;
  }

  const title = 'Initialize Project';

  async function inputProjectName(input: MultiStepInput, state: Partial<State>) {
    state.projectName = await input.showInputBox({
      title,
      step: 1,
      totalSteps: 7,
      value: state.projectName || '',
      prompt: 'Choose a Name for your project, this will be part of schema name[s] -',
      validate: validateRequiredValueOnlyNumbersAlphaUScore,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => pickConnectionMode(input, state);
  }

  async function pickConnectionMode(input: MultiStepInput, state: Partial<State>) {
    const modes = [{label: "SQLNET"}, {label: "REST"}];
    state.connectionMode = await input.showQuickPick({
      title,
      step: 2,
      totalSteps: 7,
      placeholder: 'Pick a connection mode',
      items: modes,
      activeItem: state.connectionMode || modes[0],
      shouldResume: shouldResume,
      canSelectMany: false
    });

    if (state.connectionMode.label === "REST") {
      commands.executeCommand('dbFlux.showRESTCompileGuide');
      return (input: MultiStepInput) => confirmRESTPrerequisite(input, state);
    }
    return (input: MultiStepInput) => pickProjectType(input, state);
  }

  async function pickProjectType(input: MultiStepInput, state: Partial<State>) {
    const projectTypes = await getAvailableProjectTypes();
    state.projectType = await input.showQuickPick({
      title,
      step: 3,
      totalSteps: 7,
      placeholder: 'Pick a type',
      items: projectTypes,
      activeItem: state.projectType || projectTypes[0],
      shouldResume: shouldResume,
      canSelectMany: false
    });

    return (input: MultiStepInput) => inputConnection(input, state);
  }

  async function inputConnection(input: MultiStepInput, state: Partial<State>) {
    state.dbConnection = await input.showInputBox({
      title,
      step: 4,
      totalSteps: 7,
      value: state.dbConnection || 'localhost:1521/xepdb1',
      prompt: 'Enter connection string (localhost:1521/xepdb1)',
      validate: validateValueIsRequiered,
      shouldResume: shouldResume
    });

    return (input: MultiStepInput) => inputAppPwd(input, state);
  }

  async function inputAppPwd(input: MultiStepInput, state: Partial<State>) {
    const appUserName = (state.projectType?.label==="SingleSchema")?state.projectName:state.projectName+"_depl";
    state.dbAppPwd = await input.showInputBox({
      title,
      step: 5,
      totalSteps: 7,
      value: state.dbAppPwd || '',
      prompt: `Enter password of user ${appUserName} (creation of user scripts) `,
      validate: validateValueIsRequiered,
      shouldResume: shouldResume,
      password: true
    });

    return (input: MultiStepInput) => inputAdminName(input, state);
  }

  async function inputAdminName(input: MultiStepInput, state: Partial<State>) {
    state.dbAdminUser = await input.showInputBox({
      title,
      step: 6,
      totalSteps: 7,
      value: state.dbAdminUser || 'sys',
      prompt: 'Enter name of an Admin-User (sys, admin, ...)',
      validate: validateValueNotRequiered,
      shouldResume: shouldResume
    });

    if (state.projectType?.label !== "FlexSchema") {
      return (input: MultiStepInput) => inputCreateWorkspace(input, state);
    }
  }

  // REST-specific steps

  async function confirmRESTPrerequisite(input: MultiStepInput, state: Partial<State>) {
    const answers = [
      { label: "Yes – I have my credentials ready" },
      { label: "No – I need to install the endpoint first" }
    ];
    const choice = await input.showQuickPick({
      title,
      step: 3,
      totalSteps: 11,
      placeholder: 'Have you already installed the REST endpoint in your APEX workspace?',
      items: answers,
      activeItem: answers[0],
      shouldResume: shouldResume,
      canSelectMany: false
    });
    if (choice.label.startsWith("Yes")) {
      state.restPrerequisiteConfirmed = true;
      return (input: MultiStepInput) => inputRestWorkspace(input, state);
    }
    // "No" → return undefined → MultiStepInput chain ends
  }

  async function inputRestWorkspace(input: MultiStepInput, state: Partial<State>) {
    state.restWorkspace = await input.showInputBox({
      title,
      step: 4,
      totalSteps: 11,
      value: state.restWorkspace || state.projectName || '',
      prompt: 'Enter REST target workspace',
      validate: validateValueIsRequiered,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => inputRestAppSchema(input, state);
  }

  async function inputRestAppSchema(input: MultiStepInput, state: Partial<State>) {
    state.restAppSchema = await input.showInputBox({
      title,
      step: 5,
      totalSteps: 11,
      value: state.restAppSchema || state.projectName || '',
      prompt: 'Enter REST target app schema',
      validate: validateValueIsRequiered,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => inputRestUrlPrefix(input, state);
  }

  async function inputRestUrlPrefix(input: MultiStepInput, state: Partial<State>) {
    state.restUrlPrefix = await input.showInputBox({
      title,
      step: 6,
      totalSteps: 11,
      value: state.restUrlPrefix || '',
      prompt: 'Enter REST URL prefix (e.g. https://oracleapex.com/ords)',
      validate: validateValueIsRequiered,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => inputRestOrdsAlias(input, state);
  }

  async function inputRestOrdsAlias(input: MultiStepInput, state: Partial<State>) {
    state.restOrdsAlias = (await input.showInputBox({
      title,
      step: 7,
      totalSteps: 11,
      value: state.restOrdsAlias || defaultOrdsAlias(state.restAppSchema!),
      prompt: 'Enter ORDS alias, the URL mapping of the app schema (<prefix>/<alias>/dbflow/deploy)',
      validate: async (alias: string) => ordsAliasError(alias),
      shouldResume: shouldResume
    })).trim();
    return (input: MultiStepInput) => inputRestAppIdMap(input, state);
  }

  async function inputRestAppIdMap(input: MultiStepInput, state: Partial<State>) {
    state.restAppIdMap = await input.showInputBox({
      title,
      step: 8,
      totalSteps: 11,
      value: state.restAppIdMap || '',
      prompt: 'Enter REST app ID mapping source:target [,source:target] (optional)',
      validate: validateValueNotRequiered,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => pickRestCredentials(input, state);
  }

  async function pickRestCredentials(input: MultiStepInput, state: Partial<State>) {
    const stored = restUsesOauth(state.restUsesOauth ?? context.workspaceState.get("dbFlux_REST_USES_OAUTH")) ? "TRUE" : "FALSE";
    state.restUsesOauth = await input.showQuickPick({
      title,
      step: 9,
      totalSteps: 11,
      placeholder: 'Pick the credentials the REST endpoint was installed with',
      items: REST_CREDENTIALS,
      activeItem: REST_CREDENTIALS.find(c => c.usesOauth === stored),
      shouldResume: shouldResume,
      canSelectMany: false
    }).then(value => (value as RestCredentials).usesOauth);

    if (state.restUsesOauth === "FALSE") {
      return (input: MultiStepInput) => inputRestClientToken(input, state);
    }
    return (input: MultiStepInput) => inputRestOauthBasicB64(input, state);
  }

  async function inputRestOauthBasicB64(input: MultiStepInput, state: Partial<State>) {
    state.restOauthBasicB64 = await input.showInputBox({
      title,
      step: 10,
      totalSteps: 11,
      value: state.restOauthBasicB64 || '',
      prompt: 'Enter REST OAuth Basic B64 value (base64-encoded client_id:client_secret)',
      validate: validateValueIsRequiered,
      shouldResume: shouldResume,
      password: true
    });
    return (input: MultiStepInput) => inputRestClientToken(input, state);
  }

  async function inputRestClientToken(input: MultiStepInput, state: Partial<State>) {
    state.restClientToken = await input.showInputBox({
      title,
      step: 11,
      totalSteps: 11,
      value: state.restClientToken || '',
      prompt: 'Enter the client token: the REST_CLIENT_TOKEN value of the install output [leave blank to keep the stored one]',
      validate: validateValueNotRequiered,
      shouldResume: shouldResume,
      password: true
    });
  }

  async function inputCreateWorkspace(input: MultiStepInput, state: Partial<State>) {
    const answers = [{label:"Yes",}, {label:"No"}];
    state.createWorkspace = await input.showQuickPick({
      title,
      step: 6,
      totalSteps: 6,
      placeholder: 'Would you like to create workspace script?',
      items: answers,
      activeItem: answers[0],
      shouldResume: shouldResume,
      canSelectMany: false
    });

    if (state.createWorkspace && state.createWorkspace.label === "Yes") {
      return (input: MultiStepInput) => inputDevAdminName(input, state);
    }
  }

  async function inputDevAdminName(input: MultiStepInput, state: Partial<State>) {
    state.developerName = await input.showInputBox({
      title,
      step: 7,
      totalSteps: 7,
      value: 'wsadmin',
      prompt: 'Enter name of workspace user (Admin/Developer) you want to create',
      validate: validateValueIsRequiered,
      shouldResume: shouldResume
    });
  }

  function shouldResume() {
    // Could show a notification with the option to resume.
    return new Promise<boolean>(() => {
      // noop
    });
  }

  async function validateValueIsRequiered(name: string) {
    return (name === undefined || name.length === 0) ? 'Value is required' : undefined;
  }

  async function validateRequiredValueOnlyNumbersAlphaUScore(name: string) {
    return (name === undefined || name.length === 0) ? 'Value is required' : (!name.toLowerCase().match(/^[0-9a-z_]+$/)) ? 'Value not a valid schema name' : undefined;
  }

  async function validateValueNotRequiered() {
    return undefined;
  }




  const state = await collectInputs();

  if (state.connectionMode?.label === "REST" && !state.restPrerequisiteConfirmed) {
    window.showInformationMessage(
      "Re-run 'Initialize Project structure' once you have the credentials from the REST endpoint installation."
    );
    return;
  }

  function createFolders(state: State) {
    if (workspace.workspaceFolders) {
      createProjectFolders(workspace.workspaceFolders[0].uri.fsPath, {
        projectName: state.projectName,
        projectType: state.projectType.label as ProjectFolderType,
        restMode: state.connectionMode?.label === "REST"
      });
    }
  }

  // REST mode forces SingleSchema folder structure
  if (state.connectionMode?.label === "REST") {
    state.projectType = {label: "SingleSchema"};
  }

  createFolders(state);

  const fcontent = {
    "title" : "dbFlux - Initialization summary",
    "files" : [],
    "userFile": "",
    "installFile": ""
  };

  async function writeUserScritps(state: State) {
    if (!workspace.workspaceFolders) {
      return;
    }
    if (state.connectionMode?.label === "REST") {
      if (workspace.workspaceFolders) {
        const root = workspace.workspaceFolders[0].uri.fsPath;
        const script = installScriptFor(restUsesOauth(state.restUsesOauth));
        const relPath = path.join("db", "_setup", "rest-compile", script);
        try {
          await saveInstallScript(root, script, path.join(root, relPath));
          (fcontent.files as string[]).push(relPath);
          fcontent.installFile = relPath;
        } catch (err: unknown) {
          window.showWarningMessage(`dbFlux: Could not save ${script}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      return;
    }
    if (workspace.workspaceFolders) {

      const gitIgnore = path.resolve(workspace.workspaceFolders![0].uri.fsPath, ".gitignore");
      setLine(gitIgnore, '**/dist');

      if (state.projectType.label === "SingleSchema"){
        // write schema-user
        const singleUserFile = writeSingleUserCreationScript(state.projectName, state.dbAppPwd);
        setLine(gitIgnore, singleUserFile);
        (fcontent.files as string[]).push(singleUserFile);

      } else {
        // write proxy-user of MultiSchema and FlexSchema
        const proxyFile = writeProxyUserCreationScript(state.projectName, state.dbAppPwd);
        setLine(gitIgnore, proxyFile);
        (fcontent.files as string[]).push(proxyFile);

        // write schema users
        if (state.projectType.label === "MultiSchema") {
          const schemas = [`${state.projectName}_data`, `${state.projectName}_logic`, `${state.projectName}_app`];
          schemas.forEach((schema, index) => {
            (fcontent.files as string[]).push(writeUserCreationScript(index, schema, state.projectName));
          });
        }

      }


      // Workspace und initialen WSUser erstellen
      if (state.createWorkspace && state.createWorkspace.label === "Yes") {
        const schema_name = state.projectType.label !== "SingleSchema" ? state.projectName + "_app" : state.projectName;
        // Create Folder if not exists
        (fcontent.files as string[]).push(writeCreateWorkspaceScript(state.projectName, schema_name));

        // Create Workspace Admin
        (fcontent.files as string[]).push(writeCreateWorkspaceAdminScript(state.projectName, state.developerName, schema_name));
      }


      // write Summary Installation File
      {
        fcontent.installFile = `${ConfigurationManager.getDBFolderName()}/_setup/install.sql`;
        const userFile = path.resolve(workspace.workspaceFolders![0].uri.fsPath, fcontent.installFile);

        // create a install.sql
        writeInstallSQLFile((fcontent.files as string[]), userFile);

      }

    }
  }

  function getWebviewContent(content:any, state: State) {
    let templateName = "welcome.tmpl.html";
    if (state.connectionMode?.label === "REST") {
      templateName = "welcomeRest.tmpl.html";
    } else if (state.projectType.label === "FlexSchema") {
      templateName = "welcomeFlex.tmpl.html";
    }
    const template = Handlebars.compile(fs.readFileSync(path.resolve(__dirname, "..", "..", "dist", "templates", templateName).split(path.sep).join('/'), "utf8"));
    return template({ ...content, usesOauth: restUsesOauth(state.restUsesOauth) });
  }

  function openWebView(state: State) {
    const panel = window.createWebviewPanel(
                        'openWebview', // Identifies the type of the webview. Used internally
                        fcontent.title, // Title of the panel displayed to the user
                        ViewColumn.One, // Editor column to show the new webview panel in.
                        { // Enable scripts in the webview
                          enableScripts: true, //Set this to true if you want to enable Javascript.
                          enableCommandUris: true
                        },

                  );


    panel.webview.onDidReceiveMessage(async message => {
      if (message.command === "open") {
        if (workspace.workspaceFolders) {
          const filePath = path.join(workspace.workspaceFolders[0].uri.fsPath, Uri.parse(message.link).path);

          const uri = Uri.file(filePath);
          await window.showTextDocument(uri);
        }
      }
  });

    // And get the special URI to use with the webview
    // const cssURI = panel.webview.asWebviewUri(onDiskPath);
    fcontent.userFile = fcontent.files[fcontent.files.length-1];
    panel.webview.html = getWebviewContent(fcontent, state);
  }

  async function writeConfigFiles(state: State) {
    if (workspace.workspaceFolders) {
      context.workspaceState.update("dbFlux_mode", "dbFlux");
      context.workspaceState.update("dbFlux_PROJECT", state.projectName.toLowerCase());

      const isRest = state.connectionMode?.label === "REST";
      context.workspaceState.update("dbFlux_CONN_MODE", isRest ? "REST" : "SQLNET");

      if (isRest) {
        const { restSqlUrl, restOauthTokenUrl } = buildRestUrls(state.restUrlPrefix, state.restOrdsAlias);
        context.workspaceState.update("dbFlux_REST_WORKSPACE",      state.restWorkspace);
        context.workspaceState.update("dbFlux_REST_APP_SCHEMA",     state.restAppSchema);
        context.workspaceState.update("dbFlux_REST_SQL_URL",        restSqlUrl);
        context.workspaceState.update("dbFlux_REST_OAUTH_TOKEN_URL", restOauthTokenUrl);
        context.workspaceState.update("dbFlux_REST_APP_ID_MAP",     state.restAppIdMap || "");
        context.workspaceState.update("dbFlux_REST_USES_OAUTH",     state.restUsesOauth);
        // token-only mode asks for no Basic B64
        if (state.restOauthBasicB64) {
          await context.secrets.store(getWorkspaceRootPath()+"|dbFlux_REST_OAUTH_BASIC_B64", state.restOauthBasicB64);
        }
        if (state.restClientToken) {
          await context.secrets.store(getWorkspaceRootPath()+"|dbFlux_REST_CLIENT_TOKEN", state.restClientToken.trim());
        }

        context.workspaceState.update("dbFlux_PROJECT_MODE", "SINGLE");
        context.workspaceState.update("dbFlux_APP_SCHEMA", state.projectName.toLowerCase());
        context.workspaceState.update("dbFlux_WORKSPACE", state.projectName.toLowerCase());
      } else {
        context.workspaceState.update("dbFlux_DB_TNS", state.dbConnection);
        if (state.projectType.label === "SingleSchema") {
          context.workspaceState.update("dbFlux_DB_APP_USER", state.projectName.toLowerCase());
        } else {
          context.workspaceState.update("dbFlux_DB_APP_USER", state.projectName.toLowerCase() + "_depl");
        }

        await context.secrets.store(getWorkspaceRootPath()+"|dbFlux_DB_APP_PWD", state.dbAppPwd);
        context.workspaceState.update("dbFlux_DB_ADMIN_USER", state.dbAdminUser);

        if (state.projectType.label === "MultiSchema") {
          context.workspaceState.update("dbFlux_PROJECT_MODE", "MULTI");
          context.workspaceState.update("dbFlux_DATA_SCHEMA", state.projectName.toLowerCase() + "_data");
          context.workspaceState.update("dbFlux_LOGIC_SCHEMA", state.projectName.toLowerCase() + "_logic");
          context.workspaceState.update("dbFlux_APP_SCHEMA", state.projectName.toLowerCase() + "_app");
        } else if (state.projectType.label === "SingleSchema") {
          context.workspaceState.update("dbFlux_PROJECT_MODE", "SINGLE");
          context.workspaceState.update("dbFlux_APP_SCHEMA", state.projectName.toLowerCase());
        } else if (state.projectType.label === "FlexSchema") {
          context.workspaceState.update("dbFlux_PROJECT_MODE", "FLEX");
        }

        context.workspaceState.update("dbFlux_WORKSPACE", state.projectName.toLowerCase());
        context.workspaceState.update("dbFlux_APEX_USER", state.apexSchemaName?.toUpperCase() ?? "");
      }
    }
  }

  await writeConfigFiles(state);
  await writeUserScritps(state);
  openWebView(state);
  commands.executeCommand("dbFlux.reloadExtension");


  window.showInformationMessage(`Application structure for '${state.projectName}' successfully created`);
}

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

export async function getAvailableProjectTypes(): Promise<QuickPickItem[]> {
  return [
    {label: "FlexSchema",
     description: "Schemas defined by folder names. Connection with a proxy user prefixed with depl."},
    {label: "MultiSchema",
     description: "3 Schemas Tier (data, logic, app). All prefixed with project-name. Connection with a proxy user prefixed with depl."},
    {label: "SingleSchema",
    description: "One Schema, named by project-name. Connection with Schema-Owner."}
  ];
}

function writeInstallSQLFile(files:string[], userFile: string) {
  let content = "";
  files.forEach(file => {
    content += `@@${file}\n`;
  });

  fs.writeFileSync(userFile, content);

}

export function writeCreateWorkspaceAdminScript(workspaceName:string, workspaceAdminName:string, primaryWorkspaceSchema:string):string {
  {
    const relativeFile = `${ConfigurationManager.getDBFolderName()}/_setup/workspaces/${workspaceName}/create_01_user_${workspaceAdminName}.sql`;
    const userFile = path.resolve(workspace.workspaceFolders![0].uri.fsPath, relativeFile);
    const template = Handlebars.compile(fs.readFileSync(path.resolve(__dirname, "..", "..", "dist", "templates", "create_workspace_user.tmpl.sql").split(path.sep).join(path.posix.sep), "utf8"));
    const content = {
      "app_schema": primaryWorkspaceSchema,
      "workspace": workspaceName,
      "user_name": workspaceAdminName,
    };

    fs.writeFileSync(userFile, template(content));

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
    const template = Handlebars.compile(fs.readFileSync(path.resolve(__dirname, "..", "..", "dist", "templates", "create_workspace.tmpl.sql").split(path.sep).join(path.posix.sep), "utf8"));
    const content = {
      "app_schema": primaryWorkspaceSchema,
      "workspace": workspaceName
    };

    fs.writeFileSync(workspaceFile, template(content));
    return relativeFile;
  }
}

function writeProxyUserCreationScript(projectName:string, proxyPassword:string) : string {
  const relativeFile = `${ConfigurationManager.getDBFolderName()}/_setup/users/00_create_${projectName}_depl.sql`;
  const proxyUser = path.resolve(workspace.workspaceFolders![0].uri.fsPath, relativeFile);
  const template = Handlebars.compile(fs.readFileSync(path.resolve(__dirname, "..", "..", "dist", "templates", "user_proxy.tmpl.sql").split(path.sep).join(path.posix.sep), "utf8"));
  const content = {
    "proxy_user": `${projectName}_depl`,
    "db_app_pwd": proxyPassword
  };

  fs.writeFileSync(proxyUser, template(content));
  return relativeFile;
}

function writeSingleUserCreationScript(projectName:string, singlePassword:string) : string {
  const relativeFile = `${ConfigurationManager.getDBFolderName()}/_setup/users/01_create_${projectName}.sql`;
  const schemaUser = path.resolve(workspace.workspaceFolders![0].uri.fsPath, relativeFile);
  const template = Handlebars.compile(fs.readFileSync(path.resolve(__dirname, "..", "..", "dist", "templates", "user_single_app.tmpl.sql").split(path.sep).join(path.posix.sep), "utf8"));
  const content = {
    "data_schema": `${projectName}`,
    "db_app_pwd": singlePassword
  };

  fs.writeFileSync(schemaUser, template(content));
  return relativeFile;
}

export function writeUserCreationScript(index: number, schema: string, projectName: string) {
  let idx = index+1;

  // when addionally add schema, this will be -1
  if (index === -1) {
    idx = fs.readdirSync(path.resolve(workspace.workspaceFolders![0].uri.fsPath, `${ConfigurationManager.getDBFolderName()}/_setup/users`)).length;
  }

  const relativeFile = `${ConfigurationManager.getDBFolderName()}/_setup/users/0${idx}_create_${schema}.sql`;
  const schemaUser = path.resolve(workspace.workspaceFolders![0].uri.fsPath, relativeFile);
  const template = Handlebars.compile(fs.readFileSync(path.resolve(__dirname, "..", "..", "dist", "templates", "user_default.tmpl.sql").split(path.sep).join(path.posix.sep), "utf8"));
  const content = {
    // the folder may be numbered (03_logic), the schema is not
    "data_schema": stripNumericPrefix(schema),
    "proxy_user": `${projectName}_depl`,
  };

  fs.writeFileSync(schemaUser, template(content));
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
    const userFile = path.resolve(workspace.workspaceFolders![0].uri.fsPath, installFile);
    if (existsSync(userFile)) {

      writeInstallSQLFile(getFilesForInstallSQL(), userFile);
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