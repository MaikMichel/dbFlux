import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import * as path from "path";
import { Selection, Uri, window, workspace } from "vscode";

// the snippet file of the workspace both snippet wizards write to
export const workspaceSnippetFile = path.join(".vscode", "dbflux.code-snippets");

// Adds the snippet under snippetKey to .vscode/dbflux.code-snippets (created when missing) and shows it.
// An existing snippet of the key is only overwritten when the user answers "Process".
export async function writeWorkspaceSnippet(snippetKey: string, snippet: object): Promise<void> {
  if (!workspace.workspaceFolders) {
    return;
  }
  const snippetFile = path.join(workspace.workspaceFolders[0].uri.fsPath, workspaceSnippetFile);

  let snippets: Record<string, unknown> = {};
  if (existsSync(snippetFile)) {
    snippets = JSON.parse(readFileSync(snippetFile).toString());
  } else {
    mkdirSync(path.dirname(snippetFile), { recursive: true });
    writeFileSync(snippetFile, "{}");
  }

  if (snippets[snippetKey] !== undefined) {
    const answer = await window.showWarningMessage(`Existing ObjectType: "${snippetKey}" found, process to overwrite?`, "Process", "No");
    if (answer !== "Process") {
      return;
    }
  }

  snippets[snippetKey] = snippet;
  writeFileSync(snippetFile, JSON.stringify(snippets, null, 2));

  // open the snippet file with the key selected
  workspace.openTextDocument(Uri.file(snippetFile)).then(doc => {
    window.showTextDocument(doc, {preview: false}).then(editor => {
      const indx = editor.document.getText().indexOf(snippetKey);
      editor.selection = new Selection(editor.document.positionAt(indx), editor.document.positionAt(indx + snippetKey.length));
      editor.revealRange(editor.selection);
    });
  });

  await window.showInformationMessage(`ObjectType "${snippetKey}" Snippet added to snippet file: ${workspaceSnippetFile.split(path.sep).join(path.posix.sep)}`);
}
