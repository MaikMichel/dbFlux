import * as assert from 'assert';
import { Task } from 'vscode';

import { assertEnvironmentSnapshot, toSnapshot } from '../../helpers/environmentSnapshot';
import { exportCells, IExportCell } from '../../helpers/exportCells';
import { dbFlowExportProject, ExportMode, exportModes, exportProjects, IExportProject } from '../../helpers/exportProjects';
import { dbFluxSecrets, levelAPlaceholders } from '../../helpers/fixtureProjects';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A: the 10 export commands (SQLNET) build the environment recorded in test/snapshots/<cell>.SQLNET.<mode>.json.
// Level B replays them (b/exports.replay.test.ts). A dbFlux project builds the same environment as its dbFlow twin.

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
			: fakeContext(p.dbFluxState, dbFluxSecrets(root));
		if (cell.opensFile) {
			await openInEditor(root, cell.file(p));
		}
		cell.submit(p);
		const tasks = await cell.provider(context).provideTasks() ?? [];
		assert.strictEqual(tasks.length, 1);
		return { root, task: tasks[0] };
	}

	const values = (root: string, p: IExportProject) => levelAPlaceholders(root, { APP_ID: p.appId });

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
