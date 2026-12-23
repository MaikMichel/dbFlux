
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from 'fs';
import * as path from "path";
import { QuickPickItem, window, workspace } from 'vscode';
import { dbFolderDef } from './InitializeProjectWizard';
import { writeWorkspaceSnippet } from './WorkspaceSnippets';
import { MultiStepInput } from './InputFlowAction';
import { toFlatPropertyMap } from '../helper/utilities';



export async function createObjectTypeSnippetWizard() {
  const title = 'dbFlux: Create ObjectType Snippet';

  interface State {
    title:               string;
    step:                number;
    totalSteps:          number;

    objectTypeExtension: QuickPickItem;
    objectType:          QuickPickItem;

    content:             string | undefined;
  }

  async function collectInputs() {
    const state = {} as Partial<State>;

    // default extension
    state.objectTypeExtension = {"label":"sql"};

    await MultiStepInput.run(input => pickObjectType(input, state));
    return state as State;
  }


  async function inputObjectTypeExtension(input: MultiStepInput, state: Partial<State>) {
    const availableExtensions = await getAvailableObjectTypeExtensions(state.objectType?.label!);
    state.objectTypeExtension = await input.showQuickPick({
      title,
      step: 1,
      totalSteps: 2,
      placeholder: 'Choose a File-Extension',
      items: availableExtensions,
      activeItem: availableExtensions[0],
      shouldResume: shouldResume,
      canSelectMany: false
    });

  }

  async function pickObjectType(input: MultiStepInput, state: Partial<State>) {
    const objectTypes = await getAvailableObjectTypes();
    state.objectType = await input.showQuickPick({
      title,
      step: 1,
      totalSteps: 2,
      placeholder: 'Pick an object type',
      items: objectTypes,
      activeItem: objectTypes[0],
      shouldResume: shouldResume,
      canSelectMany: false,
    });

    if (state.objectType?.label === "sources-packages" || state.objectType?.label === "sources-types") {
      return (input: MultiStepInput) => inputObjectTypeExtension(input, state);
    }
  }


  function shouldResume() {
    // Could show a notification with the option to resume.
    return new Promise<boolean>(() => {
      // noop
    });
  }


  const state = await collectInputs();


  // key: object type folder and extension (sources-packages.pks)
  const snippetKey = state.objectType.label + "." + state.objectTypeExtension?.label;

  // the selected content or the shipped dbFlux default snippet
  state.content = (await getSnippText(snippetKey))?.text;
  await writeWorkspaceSnippet(snippetKey, {
    "body" : state.content?.replaceAll("\r\n", "\n").split("\n")
  });
}


export async function getAvailableObjectTypes(): Promise<QuickPickItem[]> {
  if (workspace.workspaceFolders){
    const folders = Object.keys(toFlatPropertyMap(dbFolderDef[0], "-"));
    folders.push("tables");

    const folderNames = folders.sort().map(function(element){return {"label":element, "description": path.parse(element).name, "alwaysShow": false};});

    return folderNames;
  }

  return [{label: ""}];
}

export async function getAvailableObjectTypeExtensions(objectTypePath:string): Promise<QuickPickItem[]> {
  if (workspace.workspaceFolders){
    const objectTypeExtensions:QuickPickItem[] = [];

    if (objectTypePath === "sources-packages") {
      objectTypeExtensions.push({"label":"pks", "description":"Package Specification"});
      objectTypeExtensions.push({"label":"pkb", "description":"Package Body"});
      objectTypeExtensions.push({"label":"sql", "description":"Simple SQL File"});
    } else if (objectTypePath === "sources-types") {
      objectTypeExtensions.push({"label":"tps", "description":"Type Specification"});
      objectTypeExtensions.push({"label":"tpb", "description":"Type Body"});
      objectTypeExtensions.push({"label":"sql", "description":"Simple SQL File"});
    } else {
      objectTypeExtensions.push({"label":"sql", "description":"Simple SQL File"});
    }

    return objectTypeExtensions;
  }

  return [{label: ""}];
}


async function getSnippText(snippetKey:string) {
  const editor = window.activeTextEditor;
  let text = editor?.document.getText(editor.selection);

  // no selection, or no editor at all
  if (!text) {
    // read snippet file from extension itself
    const extentionSnippetFile = path.resolve(__dirname, "..", "..", "snippets", "snippets.json").split(path.sep).join(path.posix.sep);

    if (existsSync(extentionSnippetFile)) {
      // parse it
      const targetSnippetContent = JSON.parse(readFileSync(extentionSnippetFile).toString());

      // try to find then key
      if (targetSnippetContent["dbflux-" + snippetKey] !== undefined) {
        const snippet = targetSnippetContent["dbflux-" + snippetKey];
        text = snippet.body.join("\n");
      }
    }
  }



  return { text, type: editor?.document.languageId };
}