import { ExtensionContext, Task } from 'vscode';

import { ExportDBObjectProvider, ExportDBSchemaProvider } from '../../provider/ExportDBSchemaProvider';
import { ExportCurrentPluginFileProvider, ExportPluingFilesProvider } from '../../provider/ExportPluginFilesProvider';
import { ExportCurrentStaticFileProvider, ExportStaticFilesProvider } from '../../provider/ExportStaticFilesProvider';
import { ExportTaskPluginProvider, ExportTaskProvider } from '../../provider/ExportTaskProvider';
import { RemoveStaticFileProvider } from '../../provider/RemoveStaticFileProvider';
import { RestTaskProvider } from '../../provider/RestTaskProvider';
import {
	exportAPEXPluginRequest, exportAPEXRequest, exportCurrentPluginFileRequest, exportCurrentStaticFileRequest, exportObjectRequest,
	exportPluginFilesRequest, exportRESTRequest, exportSchemaRequest, exportStaticFilesRequest, removeStaticFileRequest,
} from '../../stores/TaskRunRequest';
import { IExportProject } from './exportProjects';

// The 10 export commands (Export APEX Application ... Remove Static Application File): how level A asks each
// provider for its task. SQLNET: a/exports.snapshot.test.ts, REST: a/restCells.snapshot.test.ts.

export interface IExportCell {
	name: string;    // snapshot name prefix, the task name
	title: string;   // command title
	provider: (context: ExtensionContext) => { provideTasks(): Thenable<Task[]> | undefined };
	submit: (p: IExportProject) => void;
	file: (p: IExportProject) => string;  // picked folder or active file
	opensFile?: boolean;
}

export const exportCells: IExportCell[] = [
	{ name: 'exportAPEX', title: 'Export APEX Application', provider: c => new ExportTaskProvider(c),
		submit: p => exportAPEXRequest.submit({ appFolder: p.apexFolder }), file: p => p.apexFolder },
	{ name: 'exportAPEXPlugin', title: 'Export APEX Plugin', provider: c => new ExportTaskPluginProvider(c),
		submit: p => exportAPEXPluginRequest.submit({ pluginFolder: p.pluginFolder }), file: p => p.pluginFolder },
	{ name: 'exportREST', title: 'Export REST Module', provider: c => new RestTaskProvider(c),
		submit: p => exportRESTRequest.submit({ restModule: p.restModule }), file: p => p.restModule },
	{ name: 'exportSchema', title: 'Export DB Schema into Folder', provider: c => new ExportDBSchemaProvider(c),
		submit: p => exportSchemaRequest.submit({ schemaName: p.appSchemaFolder, schemaNameNew: `${p.appSchemaFolder}_new` }), file: p => `db/${p.appSchemaFolder}` },
	{ name: 'exportObject', title: 'Export DB Object (current)', provider: c => new ExportDBObjectProvider(c), opensFile: true,
		submit: p => exportObjectRequest.submit({ schemaName: p.appSchemaFolder, schemaNameNew: p.appSchemaFolder }), file: p => p.packageSpec },
	{ name: 'exportStaticFiles', title: 'Export Static Application Files', provider: c => new ExportStaticFilesProvider(c),
		submit: p => exportStaticFilesRequest.submit({ appFolder: p.apexFolder }), file: p => p.apexFolder },
	{ name: 'exportCurrentStaticFile', title: 'Export Static Application File (current)', provider: c => new ExportCurrentStaticFileProvider(c), opensFile: true,
		submit: () => exportCurrentStaticFileRequest.submit({}), file: p => p.staticFile },
	{ name: 'exportPluginFiles', title: 'Export Plugin Files', provider: c => new ExportPluingFilesProvider(c),
		submit: p => exportPluginFilesRequest.submit({ pluginFolder: p.pluginFolder }), file: p => p.pluginFolder },
	{ name: 'exportCurrentPluginFile', title: 'Export Plugin File (current)', provider: c => new ExportCurrentPluginFileProvider(c), opensFile: true,
		submit: () => exportCurrentPluginFileRequest.submit({}), file: p => p.pluginFile },
	{ name: 'removeCurrentStaticFile', title: 'Remove Static Application File (current)', provider: c => new RemoveStaticFileProvider(c), opensFile: true,
		submit: () => removeStaticFileRequest.submit({}), file: p => p.staticFile },
];
