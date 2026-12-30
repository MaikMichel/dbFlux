import { window } from "vscode";
import type { IProjectInfos } from "../provider/AbstractBashTaskProvider";
import { ConfigurationManager } from "./ConfigurationManager";
import { LoggingService } from "./LoggingService";
import { isRestMode } from "./ModeGuard";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const which = require('which');

// Runs the action of a command once its SQL client is found on PATH; REST projects need none.
// A missing client and an error of the action are shown as what they are.
export async function runWithSqlCli(projectInfos: Pick<IProjectInfos, "dbConnMode">, action: () => Promise<void>,
                                    cli: string = ConfigurationManager.getCliToUseForCompilation()): Promise<void> {
  if (!isRestMode(projectInfos)) {
    try {
      await which(cli);
    } catch (e) {
      report(`dbFlux: No executable ${cli} found on path!`, e);
      return;
    }
  }

  try {
    await action();
  } catch (e) {
    report(`dbFlux: ${e instanceof Error ? e.message : String(e)}`, e);
  }
}

function report(message: string, e: unknown) {
  LoggingService.logError(message, e);
  window.showErrorMessage(message);
}
