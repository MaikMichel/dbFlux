
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { QuickPickItem, window, Uri, workspace, commands, Position, SnippetString, TextDocument, TextEditor } from 'vscode';
import { matchRuleShort, showInformationProgress, stripSuffix, toFlatPropertyMap, warnUnchangedFiles, writeNewFile } from '../helper/utilities';
import * as path from "path";
import { existsSync, mkdirSync, PathLike, readdirSync, writeFileSync } from 'fs';
import { MultiStepInput } from './InputFlowAction';
import { dbFolderDef } from './InitializeProjectWizard';
import { shippedSnippetBody, workspaceSnippetBody } from './WorkspaceSnippets';
import { execSync } from 'child_process';
import { LoggingService } from '../helper/LoggingService';
import { ConfigurationManager } from '../helper/ConfigurationManager';



export async function createObjectWizard() {
  const title = 'dbFlux: Create Object';

  interface State {
    title: string;
    step: number;
    totalSteps: number;

    objectName: string;
    objectType: QuickPickItem;
  }

  async function collectInputs() {
    const state = {} as Partial<State>;

    await MultiStepInput.run(input => pickObjectType(input, state));
    return state as State;
  }


  async function inputObjectName(input: MultiStepInput, state: Partial<State>) {
    state.objectName = await input.showInputBox({
      title,
      step: 2,
      totalSteps: 2,
      value: state.objectName || '',
      prompt: 'Enter ObjectName',
      validate: validateValueIsRequiered,
      shouldResume: shouldResume
    });

  }

  async function pickObjectType(input: MultiStepInput, state: Partial<State>) {
    const objectTypes = await getAvailableObjectTypes();
    state.objectType = await input.showQuickPick({
      title,
      step: 1,
      totalSteps: 2,
      placeholder: 'Fuzzy pick an object',
      items: objectTypes,
      activeItem: objectTypes[0],
      shouldResume: shouldResume,
      canSelectMany: false
    });

    return (input: MultiStepInput) => inputObjectName(input, state);
  }


  function shouldResume() {
    // Could show a notification with the option to resume.
    return new Promise<boolean>(() => {
      // noop
    });
  }

  async function validateValueIsRequiered(name: string) {

    return (name == undefined || name.length === 0) ? 'Value is required' : undefined;
  }



  const state = await collectInputs();

  if (workspace.workspaceFolders){
    const fileF = path.join(workspace.workspaceFolders[0].uri.fsPath , state.objectType.label, state.objectName);
    const dirname = path.dirname(fileF).split(path.sep).pop() || '';
    const fileE = path.extname(fileF);


    const myExt = new Map<string, string>([
      ["packages", "pks"],
      ["types", "tps"],
      ["js", "js"],
      ["css", "css"]
  ]);

    const extension = "." + (myExt.has(dirname)?myExt.get(dirname):"sql");
    const baseF = stripSuffix(path.basename(fileF), fileE);

    // create directory if not exists
    const targetDir = path.join(workspace.workspaceFolders[0].uri.fsPath, state.objectType.label);
    if (!existsSync(targetDir)) {
      mkdirSync(targetDir, {recursive:true});
    }

    // packages and types also get a body
    const bodies = new Map<string, string>([[".pks", ".pkb"], [".tps", ".tpb"]]);
    const bodyExtension = bodies.get(extension);
    const files = [extension, ...(bodyExtension ? [bodyExtension] : [])].map(ext => path.join(targetDir, baseF + ext));

    // an existing file is never overwritten, it holds the code of the object
    const created = files.filter(file => writeNewFile(file, ""));
    const unchanged = files.filter(file => !created.includes(file));

    workspace.openTextDocument(Uri.file(files[0])).then(doc => {
      window.showTextDocument(doc, {preview: false});
    });

    if (unchanged.length > 0) {
      warnUnchangedFiles(unchanged);
    }
    if (created.length > 0) {
      const extensions = created.map(file => path.extname(file).substring(1));
      showInformationProgress(`File for object '${baseF}${extensions.length > 1 ? `(${extensions.join('/')})` : `.${extensions[0]}`}' successfully created`);
    }


  }
}

export async function getAvailableObjectTypes(): Promise<QuickPickItem[]> {
  if (workspace.workspaceFolders){
    const folders:string[] = [];

    const wsRoot = workspace.workspaceFolders[0].uri.fsPath;
    const sourceDB = path.join(wsRoot, ConfigurationManager.getDBFolderName());
    const sourceStatic = path.join(wsRoot, "static");
    const originalPath = Object.keys(toFlatPropertyMap(dbFolderDef[0]));

    // a project without static/ (or db/) has no folders there
    const getSchemaFolders = (source: PathLike) => !existsSync(source) ? [] :
        readdirSync(source, { withFileTypes: true })
        .filter((dirent) => {
          return dirent.isDirectory() && !["_setup", ".setup", "sys", "dist", ".hooks"].includes(dirent.name);
        })
        .map((dirent) => path.join(source.toString(), dirent.name));

    for (const schemaPath of [ ... getSchemaFolders(sourceDB)]) {
      // known structure
      for (const opath of originalPath) {
        const folderString = schemaPath + "/" + (opath as string);

        if (folderString.includes("tables/tables_ddl")) {
          folders.push(folderString.replace(wsRoot + path.sep, '').replace(/\\/g, '/').replace("tables/tables_ddl", "tables"));
        }
        folders.push(folderString.replace(wsRoot + path.sep, '').replace(/\\/g, '/'));

      }

      // real file path
      for (const folderItem of walkSync(schemaPath)) {
        const folderString = (folderItem as string);
        if (folderString.includes("tables" + path.sep + "tables_ddl")) {
          folders.push(folderString.replace(wsRoot + path.sep, '').replace(/\\/g, '/').replace("tables/tables_ddl", "tables"));
        }
        folders.push(folderString.replace(wsRoot + path.sep, '').replace(/\\/g, '/'));
      }
    }

    for (const schemaPath of [ ... getSchemaFolders(sourceStatic)]) {
      for (const folderItem of walkSync(schemaPath)) {
        folders.push((folderItem as string).replace(wsRoot + path.sep, '').replace(/\\/g, '/'));
      }
    }

    folders.push(".hooks/pre");
    folders.push(".hooks/post");
    folders.push(ConfigurationManager.getDBFolderName() + "/.hooks/pre");
    folders.push(ConfigurationManager.getDBFolderName() + "/.hooks/post");

    const uniqueFolders = [...new Set(folders)];
    const folderNames = uniqueFolders.map(function(element){return {"label":element, "description": path.parse(element).name, "alwaysShow": false};});

    return folderNames;
  }

  return [{label: ""}];
}

// Fills a new, empty file with the snippet of its object type: views.sql for db/<schema>/views/emp_v.sql.
// A snippet of the user wins over the one dbFlux ships (dbflux-views.sql).
export async function callSnippet(wsPath: string, document: TextDocument, showTimeout = 5000): Promise<void> {
  if (document.uri.scheme !== 'file' || document.getText().length > 0) {
    return;
  }

  const file = document.fileName;
  const wsPathComponents = path.normalize(wsPath).split(path.sep);

  let restComponents = path.normalize(file).split(path.sep).slice(wsPathComponents.length + 2);
  restComponents.pop();

  // inside static is another deep level
  if (matchRuleShort(file.replace(/\\/g, '/'), '*/static/*/src/*')) {
    restComponents = restComponents.slice(restComponents.length - 2);
  }

  const snippetName = restComponents.join('-') + path.parse(file).ext;
  LoggingService.logInfo(`snippetName to look for: ${snippetName}`);

  // The document is opened before its editor is shown. Until then the previous file is the active one,
  // and the snippet would go there.
  const editor = await editorOf(document, showTimeout);
  if (editor === undefined || document.getText().length > 0) {
    return;
  }

  const insert = (body: string) => editor.insertSnippet(new SnippetString(body), new Position(0, 0));

  // the user's snippets can be in any snippet file: dbFlux reads the one it writes to, VS Code looks up the
  // others and inserts into the active editor
  const ownBody = workspaceSnippetBody(wsPath, snippetName);
  if (ownBody !== undefined) {
    await insert(ownBody);
  } else {
    await commands.executeCommand('editor.action.insertSnippet', { name: snippetName });
  }
  if (document.getText().length > 0) {
    showInformationProgress(`Your snippet ${snippetName} was applied.`);
    return;
  }

  // VS Code finds the shipped snippets only in files of the language plsql, which .sql and .pks files are not
  // without a PL/SQL extension (#16). So dbFlux inserts them itself.
  const body = shippedSnippetBody(`dbflux-${snippetName}`);
  if (body !== undefined && document.getText().length === 0 && await insert(body)) {
    window.showInformationMessage(`dbFlux snippet dbflux-${snippetName} was applied. See help if you want to remove it by your own.`);
  }
}

// the editor of the document once it is the active one; undefined when it isn't shown within the timeout
function editorOf(document: TextDocument, timeout: number): Promise<TextEditor | undefined> {
  const active = () => window.activeTextEditor?.document === document ? window.activeTextEditor : undefined;
  if (active()) {
    return Promise.resolve(active());
  }
  return new Promise(resolve => {
    const done = (editor: TextEditor | undefined) => {
      clearTimeout(timer);
      listener.dispose();
      resolve(editor);
    };
    const timer = setTimeout(() => done(undefined), timeout);
    const listener = window.onDidChangeActiveTextEditor(() => {
      if (active()) {
        done(active());
      }
    });
  });
}

export async function createTableDDL() {

  interface State {
    title: string;
    step: number;
    totalSteps: number;

    objectName: string;
    objectType: QuickPickItem;
  }

  async function collectInputs() {
    const state = {} as Partial<State>;

    await MultiStepInput.run(input => pickObjectType(input, state));
    return state as State;
  }

  const title = 'dbFlux: Create TableDDL File';



  async function pickObjectType(input: MultiStepInput, state: Partial<State>) {
    const objectTypes = await getAllTableFiles();
    const currentFQickPick = await getQuickPickFromCurrentFile(objectTypes);

    state.objectType = await input.showQuickPick({
      title,
      step: 1,
      totalSteps: 1,
      placeholder: 'Fuzzy pick a table',
      items: objectTypes,
      activeItem: currentFQickPick,
      shouldResume: shouldResume,
      canSelectMany: false
    });
  }


  function shouldResume() {
    // Could show a notification with the option to resume.
    return new Promise<boolean>(() => {
      // noop
    });
  }



  //
  const state = await collectInputs();

  if (state.objectType.label && workspace.workspaceFolders) {
    // find max num used
    const folderParts = state.objectType.label.replace("/tables/", "/tables/tables_ddl/").split("/");
    folderParts.pop();
    const regex = /\d+/g;
    let nextNum = 0;


    const tableDDLFolder = path.join(workspace.workspaceFolders[0].uri.fsPath, ConfigurationManager.getDBFolderName(), folderParts.join("/"));

    // document.write(matches);
    if (existsSync(tableDDLFolder)) {
      // only <table>.<num>.sql: not dept_emp.7.sql for emp, and not the digits of emp_2024.1.sql
      const files = readdirSync(tableDDLFolder, { withFileTypes: true }).filter((dirent) => {
        return !dirent.isDirectory() && dirent.name.startsWith(state.objectType.description!+".");
      });

      for (const folderItem of files) {
        const match = folderItem.name.substring(state.objectType.description!.length).match(regex);
        if (match) {
          const num = parseInt(match[0]);
          if (num > nextNum) {
            nextNum = num;
          }
        }
      }
    } else {
      mkdirSync(tableDDLFolder);
    }

    const newDDLFileName = path.join(tableDDLFolder, state.objectType.description! + "." + (nextNum + 1) + ".sql");

    const ws:string = workspace.workspaceFolders[0].uri.fsPath;

    // if git folder exists then try to get git diff
    if (existsSync(path.join(ws, ".git"))) {
      const gitCommand = 'git diff --unified=0 ' + path.join(ConfigurationManager.getDBFolderName(), state.objectType.label); // + " | grep -Po '(?<=^\+)(?!\+\+).*'";
      const output = execSync(gitCommand, { cwd:ws }).toString().split("\n").filter((line) => {
        return line.match(/(?<=^[+-])(?![(++)(--)]).*/);
      });
      writeFileSync(newDDLFileName, "/** \n  modified lines in " + state.objectType.description + ".sql\n" + "    " + output.join('\n    ') + "\n**/");
    } else {
      writeFileSync(newDDLFileName, "/** \n  alter table " + state.objectType.description  + "\n**/");
    }


    showInformationProgress(`File '${newDDLFileName}' successfully created`);

    workspace.openTextDocument(Uri.file(newDDLFileName)).then(doc => {
      window.showTextDocument(doc, {preview: false});
    });
  }
}

function *walkSync(dir:string):any {
  const files = readdirSync(dir, { withFileTypes: true });
  for (let i = 0; i < files.length; i++) {
    if (files[i].isDirectory() && files[i].name !== "dist") {
      // check if there is any subdir in filder
      if (subDirExists(path.join(dir, files[i].name))){
        yield* walkSync(path.join(dir, files[i].name));
      } else {
        yield path.join(dir, files[i].name);
      }
    }
  }
}



function subDirExists(dir: string):boolean {
  const files = readdirSync(dir, { withFileTypes: true });
  for (let i = 0; i < files.length; i++) {
    if (files[i].isDirectory()) {
      return true;
    }
  }
  return false;
}

export async function getAllTableFiles(): Promise<QuickPickItem[]> {
  if (workspace.workspaceFolders){
    const folders:string[] = [];

    const wsRoot = workspace.workspaceFolders[0].uri.fsPath;
    const sourceDB = path.join(wsRoot, ConfigurationManager.getDBFolderName());

    const getSchemaFolders = (source: PathLike) =>
        readdirSync(source, { withFileTypes: true })
        .filter((dirent) => {
          return dirent.isDirectory() && !["_setup", ".setup", "dist", ".hooks"].includes(dirent.name);
        })
        .map((dirent) => path.join(source.toString(), dirent.name));

    for (const schemaPath of [ ... getSchemaFolders(sourceDB)]) {
      // real file path
      const folderPath = path.join(schemaPath, 'tables');
      if (existsSync(folderPath)) {
        const files = readdirSync(folderPath, { withFileTypes: true }).filter((dirent) => !dirent.isDirectory());

        for (const folderItem of files) {
          folders.push(path.join(folderPath, folderItem.name).replace(sourceDB + path.sep, '').replace(/\\/g, '/'));
        }
      }
    }


    const uniqueFolders = [...new Set(folders)];
    const folderNames = uniqueFolders.map(function(element){return {"label":element, "description": path.parse(element).name, "alwaysShow": false};});

    return folderNames;
  }

  return [{label: ""}];
}

export async function getQuickPickFromCurrentFile(quickPicks:QuickPickItem[]):Promise<QuickPickItem | undefined> {
  let item:QuickPickItem|undefined = undefined;
  if (window.activeTextEditor !== undefined) {
    const relativeFile = workspace.asRelativePath(window.activeTextEditor.document.uri);
    const pathBlocks = relativeFile.split(path.posix.sep);
    if (pathBlocks[pathBlocks.length-2] === 'tables') {
      const tempItem = quickPicks.find(quickPick => (relativeFile.includes(quickPick.label)));
      item = tempItem?tempItem:item;
    }
  }

  return item;
}

export async function getQuickPickFromCurrentSelection(quickPicks:QuickPickItem[]):Promise<QuickPickItem|undefined> {
  let item:QuickPickItem|undefined = undefined;

  if (window.activeTextEditor !== undefined) {
    const editor = window.activeTextEditor;
    const text = editor?.document.getText(editor.selection);

    if (text) {
      const tempItem = quickPicks.find(quickPick => text.includes(quickPick.description!));
      item = tempItem?tempItem:item;
    }
  }

  return item;
}