import { window } from "vscode";
import { IProjectInfos } from "../provider/AbstractBashTaskProvider";
import { LoggingService } from "./LoggingService";

// Runtime guards for commands package.json hides in a mode (enablement or command palette "when").
// Keybindings and executeCommand bypass enablement, so every such handler asks its guard first.

// where a command is not available: the end of the refusal message
export type RefusedIn = "REST mode" | "SINGLE mode" | "a dbFlow project" | "a dbFlux project";

export function refusalMessage(feature: string, refusedIn: RefusedIn): string {
  return `dbFlux: ${feature} is not available in ${refusedIn}.`;
}

// Shows the refusal when refused is true. Returns refused: true means the command has to stop.
export function refuseCommand(refused: boolean, feature: string, refusedIn: RefusedIn): boolean {
  if (!refused) {
    return false;
  }
  const message = refusalMessage(feature, refusedIn);
  LoggingService.logInfo(message);
  window.showWarningMessage(message);
  return true;
}

// REST projects run everything through rest_compile and the REST export scripts.
// Commands that need a SQL*Net connection (sqlplus/sql, admin user, custom triggers) can't work there.
export function isRestMode(projectInfos: Pick<IProjectInfos, "dbConnMode"> | undefined): boolean {
  return projectInfos?.dbConnMode === "REST";
}

export function restModeRefusalMessage(feature: string): string {
  return refusalMessage(feature, "REST mode");
}

// guard of the SQLNET-only commands (enablement "!isRestMode")
export function refuseInRestMode(projectInfos: Pick<IProjectInfos, "dbConnMode"> | undefined, feature: string): boolean {
  return refuseCommand(isRestMode(projectInfos), feature, "REST mode");
}
