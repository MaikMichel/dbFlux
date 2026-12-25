import { ConfigurationManager } from "./ConfigurationManager";
import { isRestMode } from "./ModeGuard";
import type { IProjectInfos } from "../provider/AbstractBashTaskProvider";

// DBFLOW_ENABLE_WARNINGS of the compile scripts. SQLNET runs it as a statement; over REST it is the
// enable-warnings header, which takes only a dbms_warning value without quotes and blanks (see the client
// contract). Empty when warnings are off.
export function enableWarningsSetting(projectInfos: Pick<IProjectInfos, "dbConnMode">): string {
  if (!ConfigurationManager.getShowWarningMessages()) {
    return "";
  }
  const excluded = ConfigurationManager.getWarningsToExclude();
  if (!isRestMode(projectInfos)) {
    return `ALTER SESSION SET PLSQL_WARNINGS = 'ENABLE:ALL', 'DISABLE:(${excluded.join(", ")})';`;
  }
  const codes = excluded.map(code => String(code).replace(/\s/g, "")).filter(code => code !== "");
  return codes.length > 0 ? `ENABLE:ALL,DISABLE:(${codes.join(",")})` : "ENABLE:ALL";
}
