import { window } from "vscode";
import { IProjectInfos } from "../provider/AbstractBashTaskProvider";
import { LoggingService } from "./LoggingService";

// REST projects run everything through rest_compile and the REST export scripts.
// Commands that need a SQL*Net connection (sqlplus/sql, admin user, custom triggers) can't work there.
export function isRestMode(projectInfos: Pick<IProjectInfos, "dbConnMode"> | undefined): boolean {
  return projectInfos?.dbConnMode === "REST";
}

export function restModeRefusalMessage(feature: string): string {
  return `dbFlux: ${feature} is not available in REST mode.`;
}

// Runtime guard for SQLNET-only commands. The enablement "!isRestMode" hides them,
// but keybindings and executeCommand bypass enablement, so every such handler calls this first.
// Returns true when the command has to stop.
export function refuseInRestMode(projectInfos: Pick<IProjectInfos, "dbConnMode"> | undefined, feature: string): boolean {
  if (!isRestMode(projectInfos)) {
    return false;
  }
  const message = restModeRefusalMessage(feature);
  LoggingService.logInfo(message);
  window.showWarningMessage(message);
  return true;
}
