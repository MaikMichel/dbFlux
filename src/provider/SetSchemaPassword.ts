import { ExtensionContext, commands, window, workspace } from "vscode";
import { configurationReady, getDBFlowMode, getSchemaFolders, IProjectInfos } from "./AbstractBashTaskProvider";
import { getWorkspaceRootPath } from "../helper/utilities";
import * as path from "path";

import { ConfigurationManager } from "../helper/ConfigurationManager";
import { refuseCommand } from "../helper/ModeGuard";

export function registerSetSchemaPassword(projectInfos: IProjectInfos, context: ExtensionContext) {
  return commands.registerCommand("dbFlux.setSchemaPassword", async () => {
    // SINGLE always connects as DB_APP_USER with the app password, a schema secret would be ignored.
    // The enablement "!isSingleMode" hides the command, but keybindings and executeCommand bypass it.
    if (refuseCommand(projectInfos.projectMode === "SINGLE", "Set Schema Password", "SINGLE mode")) {
      return;
    }

    if (configurationReady(projectInfos)) {
      // Show all schemas and select one
      if (workspace.workspaceFolders) {
        const wsRoot = workspace.workspaceFolders[0].uri.fsPath;
        const sourceDB = path.join(wsRoot, ConfigurationManager.getDBFolderName());

        // no db/ folder: no schema to pick
        const schemaFolder = await window.showQuickPick(getSchemaFolders(sourceDB), {placeHolder: "dbFlux: Select Schema"});

        if (schemaFolder) {
          // remove leading numbers with underscore
          const schema = schemaFolder.replace(/^[\d_]+/, '');

          // then enter password
          const schemaPWD = await window.showInputBox({ prompt: `dbFlux: Enter Password for connection ${schema}@${projectInfos.dbTns} - Leave blank to unset password `, placeHolder: "Password", password: true });
          // canceled: a stored password stays, only an empty one unsets it
          if (schemaPWD === undefined) {
            return;
          }

          // write password base on dbFlux-Mode
          const mode = getDBFlowMode(context)!;

          // TODO: check mode to be valid first in this method
          if (["dbFlow", "dbFlux"].includes(mode)) {
            if (schemaPWD.length === 0) {
              context.workspaceState.update(`dbFlux_${schema}_PWD`, undefined);
              await context.secrets.delete(getWorkspaceRootPath() +`|dbFlux_${schema}_PWD`);
            } else {
              context.workspaceState.update(`dbFlux_${schema}_PWD`, 'secret');
              await context.secrets.store(getWorkspaceRootPath() +`|dbFlux_${schema}_PWD`, schemaPWD);
            }
          }

        } // schemaFolder

      }
    }
  });
};