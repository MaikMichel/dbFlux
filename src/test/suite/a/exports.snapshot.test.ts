import * as assert from 'assert';
import { ExtensionContext, Task } from 'vscode';

import { ExportDBObjectProvider, ExportDBSchemaProvider } from '../../../provider/ExportDBSchemaProvider';
import { ExportCurrentPluginFileProvider, ExportPluingFilesProvider } from '../../../provider/ExportPluginFilesProvider';
import { ExportCurrentStaticFileProvider, ExportStaticFilesProvider } from '../../../provider/ExportStaticFilesProvider';
import { ExportTaskPluginProvider, ExportTaskProvider } from '../../../provider/ExportTaskProvider';
import { RemoveStaticFileProvider } from '../../../provider/RemoveStaticFileProvider';
import { RestTaskProvider } from '../../../provider/RestTaskProvider';
import {
	exportAPEXPluginRequest, exportAPEXRequest, exportCurrentPluginFileRequest, exportCurrentStaticFileRequest, exportObjectRequest,
	exportPluginFilesRequest, exportRESTRequest, exportSchemaRequest, exportStaticFilesRequest, removeStaticFileRequest,
} from '../../../stores/TaskRunRequest';
import { assertEnvironmentSnapshot, toSnapshot } from '../../helpers/environmentSnapshot';
import { dbFlowExportProject, ExportMode, exportModes, exportProjects, IExportProject } from '../../helpers/exportProjects';
import { levelAValues } from '../../helpers/fixtureProjects';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A: the 10 export commands (SQLNET) build the environment recorded in test/snapshots/<cell>.SQLNET.<mode>.json.
// Level B replays them (b/exports.replay.test.ts). A dbFlux project builds the same environment as its dbFlow twin.

interface IExportCell {
	name: string;    // snapshot name prefix, the task name
	title: string;   // command title
	provider: (context: ExtensionContext) => { provideTasks(): Thenable<Task[]> | undefined };
	submit: (p: IExportProject) => void;
	file: (p: IExportProject) => string;  // picked folder or active file
	opensFile?: boolean;
}

const exportCells: IExportCell[] = [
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

suite('Level A: export commands environment snapshots (SQLNET)', () => {
	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	teardown(async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	async function exportTask(cell: IExportCell, p: IExportProject, projectType: 'dbFlow' | 'dbFlux'): Promise<{ root: string, task: Task }> {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, projectType === 'dbFlow' ? dbFlowExportProject(p.mode) : p.files);
		const context = projectType === 'dbFlow'
			? fakeContext()
			: fakeContext(p.dbFluxState, { [`${root}|dbFlux_DB_APP_PWD`]: levelAValues.appPwd });
		if (cell.opensFile) {
			await openInEditor(root, cell.file(p));
		}
		cell.submit(p);
		const tasks = await cell.provider(context).provideTasks() ?? [];
		assert.strictEqual(tasks.length, 1);
		return { root, task: tasks[0] };
	}

	const values = (root: string, p: IExportProject) => ({ WORKSPACE: root, TNS: levelAValues.tns, APP_PWD: levelAValues.appPwd, APP_ID: p.appId });

	for (const cell of exportCells) {
		for (const mode of exportModes) {
			const p = exportProjects[mode as ExportMode];

			test(`${cell.title}: a dbFlow ${mode} project connects as ${p.connectionUser}`, async () => {
				const { root, task } = await exportTask(cell, p, 'dbFlow');

				assert.strictEqual(task.name, cell.name);
				assertEnvironmentSnapshot(`${cell.name}.SQLNET.${mode}`, task, values(root, p),
					{ cell: `${cell.title} / SQLNET`, description: `dbFlow project, ${mode}`, file: cell.file(p) });
			});

			test(`${cell.title}: a dbFlux ${mode} project builds the environment of its dbFlow twin`, async () => {
				const dbFlow = await exportTask(cell, p, 'dbFlow');
				const expected = toSnapshot(dbFlow.task, values(dbFlow.root, p), { cell: cell.title });
				await closeAllEditors();
				clearTestWorkspace();
				resetCompileTaskStore();

				const dbFlux = await exportTask(cell, p, 'dbFlux');

				assert.deepStrictEqual(toSnapshot(dbFlux.task, values(dbFlux.root, p), { cell: cell.title }), expected);
			});
		}
	}
});
