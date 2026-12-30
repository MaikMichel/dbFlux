import * as assert from 'assert';
import { ShellExecution } from 'vscode';

import { getProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { ExportDBObjectProvider, ExportDBSchemaProvider, registerExportDBObjectCommand, registerExportDBSchemaCommand } from '../../../provider/ExportDBSchemaProvider';
import { registerExportAPEXCommand } from '../../../provider/ExportTaskProvider';
import { ConfigurationManager } from '../../../helper/ConfigurationManager';
import { runWithSqlCli } from '../../../helper/SqlCli';
import { ExportTaskStore } from '../../../stores/ExportTaskStore';
import { CommandDriver, ICommandStubs } from '../../helpers/commandDriver';
import { dbFlowSqlnetSingle, packageSpecPath } from '../../helpers/fixtureProjects';
import { stubQuickInputs } from '../../helpers/quickInputs';
import {
	clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, waitUntil, writeProjectFiles,
} from '../../helpers/testProject';

// Level A (#139): the export commands up to their task: a missing SQL client, any other error, a canceled wizard
suite('Level A: export commands', function () {
	this.timeout(10000);

	let driver: CommandDriver;
	const start = (stubs: ICommandStubs = {}) => { driver = new CommandDriver(fakeContext(), stubs); };

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		writeProjectFiles(testWorkspaceRoot(), dbFlowSqlnetSingle());
	});

	teardown(async () => {
		driver.dispose();
		await closeAllEditors();
		resetCompileTaskStore();
		clearTestWorkspace();
	});

	test('a missing client is reported with its name, and the action does not run', async () => {
		start({ clisOnPath: [] });
		let ran = false;
		await runWithSqlCli({ dbConnMode: 'SQLNET' }, async () => { ran = true; }, 'sql');
		assert.strictEqual(ran, false);
		assert.deepStrictEqual(driver.run.errors, ['dbFlux: No executable sql found on path!']);
	});

	for (const dbConnMode of ['SQLNET', 'REST']) {
		test(`${dbConnMode}: an error of the action is shown as it is`, async () => {
			start(dbConnMode === 'REST' ? { clisOnPath: [] } : {});
			await runWithSqlCli({ dbConnMode }, async () => { throw new Error('folder is not readable'); });
			assert.deepStrictEqual(driver.run.errors, ['dbFlux: folder is not readable']);
		});
	}

	test('Export APEX Application shows the real error', async () => {
		start();
		const store = ExportTaskStore.getInstance();
		store.getAppID = async () => { throw new Error('no access to apex/'); };
		try {
			const handler = await driver.register(async ctx => registerExportAPEXCommand(await getProjectInfos(ctx), ctx));
			await handler();
			await waitUntil(() => driver.run.errors.length > 0, () => 'no error shown');
			assert.deepStrictEqual(driver.run.errors, ['dbFlux: no access to apex/']);
		} finally {
			delete (store as any).getAppID; // back to the method of the class
		}
	});

	for (const name of ['exportSchema', 'exportObject'] as const) {
		const register = name === 'exportSchema' ? registerExportDBSchemaCommand : registerExportDBObjectCommand;
		const taskProvider: ICommandStubs['taskProvider'] = ctx => name === 'exportSchema' ? new ExportDBSchemaProvider(ctx) : new ExportDBObjectProvider(ctx);

		test(`${name}: Esc in the target schema starts no export and shows no error`, async () => {
			start({ taskProvider });
			await openInEditor(testWorkspaceRoot(), packageSpecPath);
			let asked = 0;
			const inputs = stubQuickInputs({ inputBox: () => { asked++; return undefined; } });
			try {
				const handler = await driver.register(async ctx => register(await getProjectInfos(ctx), ctx));
				await handler();
				await waitUntil(() => asked > 0, () => 'the target schema was not asked for');
				await new Promise(resolve => setTimeout(resolve, 200));
				assert.deepStrictEqual([driver.run.tasks.length, driver.run.errors], [0, []]);
			} finally {
				inputs.dispose();
			}
		});

		test(`${name}: with another name for the db folder the task exports into that folder`, async () => {
			start({ taskProvider });
			clearTestWorkspace();
			const files = Object.entries(dbFlowSqlnetSingle()).map(([file, content]) => [file.replace(/^db\//, 'database/'), content]);
			writeProjectFiles(testWorkspaceRoot(), Object.fromEntries(files));
			await openInEditor(testWorkspaceRoot(), packageSpecPath.replace(/^db\//, 'database/'));
			const inputs = stubQuickInputs({ inputBox: () => 'target' });
			const original = ConfigurationManager.getDBFolderName;
			(ConfigurationManager as any).getDBFolderName = () => 'database';
			try {
				const handler = await driver.register(async ctx => register(await getProjectInfos(ctx), ctx));
				await handler();
				const [task] = await driver.waitForTasks();
				const env = (task.execution as ShellExecution).options!.env!;
				assert.deepStrictEqual([env.DBFLOW_DB_FOLDER, env.DBFLOW_SCHEMA_NEW], ['database', 'target']);
			} finally {
				(ConfigurationManager as any).getDBFolderName = original;
				inputs.dispose();
			}
		});
	}
});
