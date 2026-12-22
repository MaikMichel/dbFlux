import { commands } from "vscode";
import type { State } from "../provider/GenerateDBFlowProjectProvider";

// Run request (see GLOSSARY.md): what one task run needs from its command. Every provider type is
// registered once at activation (see provider/TaskProviders.ts). A command runs the request of its
// provider type, the provider takes it in provideTasks. Without a pending request a provider returns no task.
export class TaskRunRequest<R> {
  // wrapped, so a run can tell its own pending request from the one of a later run
  private pending: { request: R } | undefined;

  // taskName: the task the provider builds for a request
  constructor(private readonly taskName: (request: R) => string) {}

  submit(request: R): void {
    this.pending = { request };
  }

  // the pending request, at most once
  take(): R | undefined {
    const pending = this.pending;
    this.pending = undefined;
    return pending?.request;
  }

  // submit the request and let VS Code run its task, which asks the providers for it
  async run(request: R): Promise<unknown> {
    this.submit(request);
    const submitted = this.pending;
    try {
      return await commands.executeCommand("workbench.action.tasks.runTask", `dbFlux: ${this.taskName(request)}`);
    } finally {
      // runTask asks the providers before it returns: a request nobody took must not turn up
      // in a later task list. A later run may have submitted its own request meanwhile, keep that.
      if (this.pending === submitted) {
        this.pending = undefined;
      }
    }
  }
}

const named = (taskName: string) => () => taskName;

export type TestMode = "executeTests" | "executeTestPackage" | "executeTestPackageWithCodeCoverage";

export interface IExportSchemaRunRequest {
  schemaName:    string;
  schemaNameNew: string;
}

// one request per provider type
export const compileFileRequest             = new TaskRunRequest<{ onlyTrigger: boolean }>(named("compileFile"));
export const compileSchemasRequest          = new TaskRunRequest<{ compileOption: string }>(named("compileSchemas"));
export const testRequest                    = new TaskRunRequest<{ mode: TestMode }>(request => request.mode);
export const exportAPEXRequest              = new TaskRunRequest<{ appFolder: string }>(named("exportAPEX"));
export const exportAPEXPluginRequest        = new TaskRunRequest<{ pluginFolder: string }>(named("exportAPEXPlugin"));
export const exportRESTRequest              = new TaskRunRequest<{ restModule: string }>(named("exportREST"));
export const exportSchemaRequest            = new TaskRunRequest<IExportSchemaRunRequest>(named("exportSchema"));
export const exportObjectRequest            = new TaskRunRequest<IExportSchemaRunRequest>(named("exportObject"));
export const exportStaticFilesRequest       = new TaskRunRequest<{ appFolder: string }>(named("exportStaticFiles"));
export const exportCurrentStaticFileRequest = new TaskRunRequest<object>(named("exportCurrentStaticFile"));
export const exportPluginFilesRequest       = new TaskRunRequest<{ pluginFolder: string }>(named("exportPluginFiles"));
export const exportCurrentPluginFileRequest = new TaskRunRequest<object>(named("exportCurrentPluginFile"));
export const removeStaticFileRequest        = new TaskRunRequest<object>(named("removeCurrentStaticFile"));
export const convertToDBFlowRequest         = new TaskRunRequest<object>(named("convert2dbFlow"));
export const createDBFlowRequest            = new TaskRunRequest<{ state: State }>(named("createDBFlow"));
