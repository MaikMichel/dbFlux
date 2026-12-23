import { ExtensionContext, TaskProvider, tasks } from "vscode";

import { CompileTaskProvider } from "./CompileTaskProvider";
import { CompileSchemasProvider } from "./CompileSchemasProvider";
import { TestTaskProvider } from "./TestTaskProvider";
import { ExportTaskPluginProvider, ExportTaskProvider } from "./ExportTaskProvider";
import { RestTaskProvider } from "./RestTaskProvider";
import { ExportDBObjectProvider, ExportDBSchemaProvider } from "./ExportDBSchemaProvider";
import { ExportCurrentStaticFileProvider, ExportStaticFilesProvider } from "./ExportStaticFilesProvider";
import { ExportCurrentPluginFileProvider, ExportPluingFilesProvider } from "./ExportPluginFilesProvider";
import { RemoveStaticFileProvider } from "./RemoveStaticFileProvider";
import { ConvertToDBFlowProvider } from "./ConvertToDBFlow";
import { GenerateDBFlowProjectProvider } from "./GenerateDBFlowProjectProvider";

// Registers every dbFlux task provider once, called from activate. Commands don't register providers,
// they submit a run request (stores/TaskRunRequest.ts) and run the task.
export function registerTaskProviders(context: ExtensionContext): void {
  const providers: TaskProvider[] = [
    new CompileTaskProvider(context),
    new CompileSchemasProvider(context),
    new TestTaskProvider(context),
    new ExportTaskProvider(context),
    new ExportTaskPluginProvider(context),
    new RestTaskProvider(context),
    new ExportDBSchemaProvider(context),
    new ExportDBObjectProvider(context),
    new ExportStaticFilesProvider(context),
    new ExportCurrentStaticFileProvider(context),
    new ExportPluingFilesProvider(context),
    new ExportCurrentPluginFileProvider(context),
    new RemoveStaticFileProvider(context),
    new ConvertToDBFlowProvider(context),
    new GenerateDBFlowProjectProvider(context),
  ];
  for (const provider of providers) {
    context.subscriptions.push(tasks.registerTaskProvider("dbFlux", provider));
  }
}
