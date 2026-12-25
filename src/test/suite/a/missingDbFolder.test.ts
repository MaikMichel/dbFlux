import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { getProjectInfos, getSchemaFolders, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { addCustomTriggerRun, addRESTModule } from '../../../provider/AddFolderCommands';
import { registerRunSQLcli } from '../../../provider/CompileTaskProvider';
import { registerSetSchemaPassword } from '../../../provider/SetSchemaPassword';
import { registerExecuteTestPackageCommandWithCodeCoverage, registerExecuteTestsTaskCommand, TestTaskProvider } from '../../../provider/TestTaskProvider';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFlowEnvFiles, levelAValues } from '../../helpers/fixtureProjects';
import {
	clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, resetTestTaskStore, testWorkspaceRoot, waitUntil, writeProjectFiles,
} from '../../helpers/testProject';
import { testPackageSource } from '../../helpers/utplsqlFixtures';

// #43: a project without a db/ folder, like dbFlow 4.0.0 (define_folders_and_schemas, exec-sql.sh):
// SINGLE/MULTI connect with the configured schemas, FLEX has nothing to connect to.

function projectInfos(projectMode: string): IProjectInfos {
	const multi = projectMode === 'MULTI';
	return {
		projectName: 'demo',
		projectMode,
		appSchema: multi ? 'demo_app' : 'demo',
		logicSchema: multi ? 'demo_logic' : '',
		dataSchema: multi ? 'demo_data' : '',
		dbAppUser: multi ? 'demo_depl' : 'demo',
		dbAppPwd: 'secret',
		dbAdminUser: 'sys',
		dbAdminPwd: undefined,
		dbTns: 'localhost:1521/freepdb1',
		isValid: true,
		isFlexMode: projectMode === 'FLEX',
		workspace: undefined,
		dbPasses: undefined,
		dbConnMode: 'SQLNET',
		restOauthTokenUrl: undefined,
		restSqlUrl: undefined,
		restAppSchema: undefined,
		restWorkspace: undefined,
		restUsesOauth: true,
		restClientToken: undefined,
		restAllowHttp: false,
		restProxy: undefined,
	};
}

suite('Missing db/ folder', () => {
	let driver: CommandDriver;
	let pickedFrom: string[][];

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		pickedFrom = [];
		// pick the last schema, so MULTI shows it really offered all of them
		driver = new CommandDriver(fakeContext(), {
			quickPick: items => {
				const list = items as vscode.QuickPickItem[];
				pickedFrom.push(list.map(item => item.description!));
				return list[list.length - 1];
			},
		});
	});

	teardown(() => {
		driver.dispose();
		resetCompileTaskStore();
		clearTestWorkspace();
	});

	const terminalArgs = () => driver.run.terminals.map(terminal => terminal.shellArgs);

	test('getSchemaFolders returns no folders instead of throwing', () => {
		assert.ok(!fs.existsSync(path.join(testWorkspaceRoot(), 'db')));
		assert.deepStrictEqual(getSchemaFolders(path.join(testWorkspaceRoot(), 'db')), []);
	});

	test('SINGLE: Run SQLcl connects as DB_APP_USER with the app schema', async () => {
		const handler = await driver.register(ctx => registerRunSQLcli(projectInfos('SINGLE'), 'dbFlux.run.SQLcl', 'sql', ctx));
		await handler();
		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(terminalArgs(), [['-cl', 'sql "$1"', 'sql', 'demo/"secret"@localhost:1521/freepdb1']]);
	});

	test('MULTI: Run SQL+ offers the configured schemas and connects through the proxy user', async () => {
		const handler = await driver.register(ctx => registerRunSQLcli(projectInfos('MULTI'), 'dbFlux.run.SQLplus', 'sqlplus', ctx));
		await handler();
		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(pickedFrom, [['db/demo_data', 'db/demo_logic', 'db/demo_app']]);
		assert.deepStrictEqual(terminalArgs(), [['-cl', 'sqlplus "$1"', 'sqlplus', 'demo_depl[demo_app]/"secret"@localhost:1521/freepdb1']]);
	});

	test('no stored mode, three configured schemas: Run SQL+ infers MULTI and offers them', async () => {
		const root = testWorkspaceRoot();
		const env = dbFlowEnvFiles('MULTI');
		writeProjectFiles(root, { ...env, 'build.env': env['build.env'].replace('PROJECT_MODE=MULTI\n', '') });
		const handler = await driver.register(async ctx => registerRunSQLcli(await getProjectInfos(ctx), 'dbFlux.run.SQLplus', 'sqlplus', ctx));
		await handler();
		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(pickedFrom, [['db/demo_multi_data', 'db/demo_multi_logic', 'db/demo_multi_app']]);
		assert.deepStrictEqual(terminalArgs(), [['-cl', 'sqlplus "$1"', 'sqlplus', `demo_multi_depl[demo_multi_app]/"${levelAValues.appPwd}"@${levelAValues.tns}`]]);
	});

	test('project infos without a mode: Run SQL+ infers MULTI from the configured schemas', async () => {
		const handler = await driver.register(ctx => registerRunSQLcli({ ...projectInfos('MULTI'), projectMode: undefined }, 'dbFlux.run.SQLplus', 'sqlplus', ctx));
		await handler();
		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(pickedFrom, [['db/demo_data', 'db/demo_logic', 'db/demo_app']]);
	});

	test('FLEX: Run SQLcl says there is nothing to connect to', async () => {
		const handler = await driver.register(ctx => registerRunSQLcli(projectInfos('FLEX'), 'dbFlux.run.SQLcl', 'sql', ctx));
		await handler();
		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual([...driver.run.infos, ...driver.run.warnings], ['dbFlux: no schema folders found under db/, nothing to connect to.']);
		assert.deepStrictEqual(terminalArgs(), []);
	});
});

suite('Missing db/ folder: the other callers of the schema folders do nothing', function () {
	// the utPLSQL commands start after an un-awaited CLI check (waitUntil)
	this.timeout(10000);

	let driver: CommandDriver;
	let picks: unknown[][];

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		resetTestTaskStore();
		picks = [];
		driver = new CommandDriver(fakeContext(), {
			quickPick: items => { picks.push(items); return undefined; },
			taskProvider: ctx => new TestTaskProvider(ctx),
		});
	});

	teardown(async () => {
		driver.dispose();
		await closeAllEditors();
		resetCompileTaskStore();
		resetTestTaskStore();
		clearTestWorkspace();
	});

	test('Set Schema Password offers no schema and stores nothing', async () => {
		const context = fakeContext({ dbFlux_mode: 'dbFlux' });
		const handler = await driver.register(() => registerSetSchemaPassword(projectInfos('FLEX'), context));
		await handler();

		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(picks, [[]]);
		assert.deepStrictEqual(context.workspaceState.keys(), ['dbFlux_mode']);
	});

	test('Add Custom Trigger Run (FLEX) adds the template without a schema folder', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowEnvFiles('FLEX'));

		await addCustomTriggerRun(fakeContext());

		assert.deepStrictEqual(driver.run.errors, []);
		const settings = JSON.parse(fs.readFileSync(path.join(root, '.vscode/settings.json'), 'utf8'));
		assert.strictEqual(settings['dbFlux.customTriggerRuns'][0].runFile, 'db/demo/.hooks/post/010_demo.tables.sql');
	});

	test('Add REST Module (FLEX) without rest/ asks for a schema folder first', async () => {
		await addRESTModule();

		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(driver.run.warnings, ['dbFlux: You have to add at least one Schema-folder inside rest folder. Juse user Command dbFlux: Add Schema']);
	});

	test('Execute utPLSQL tests offers no schema and starts no task', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowEnvFiles('SINGLE'));
		const handler = await driver.register(async ctx => registerExecuteTestsTaskCommand(await getProjectInfos(ctx), ctx));
		await handler();

		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(picks, []);
		assert.deepStrictEqual(driver.run.tasks, []);
	});

	test('Execute utPLSQL code coverage: a schema folder without sources/packages offers no package and starts no task', async () => {
		const root = testWorkspaceRoot();
		const testPackage = 'db/demo/tests/packages/test_demo_pkg.pks';
		writeProjectFiles(root, { ...dbFlowEnvFiles('SINGLE'), [testPackage]: testPackageSource });
		await openInEditor(root, testPackage);
		const handler = await driver.register(async ctx => registerExecuteTestPackageCommandWithCodeCoverage(await getProjectInfos(ctx), ctx));
		await handler();
		await waitUntil(() => picks.length > 0 || driver.run.errors.length > 0, () => 'no package quick pick');

		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(picks, [[]]);
		assert.deepStrictEqual(driver.run.tasks, []);
	});
});
