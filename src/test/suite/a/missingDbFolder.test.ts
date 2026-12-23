import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { getSchemaFolders, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerRunSQLcli } from '../../../provider/CompileTaskProvider';
import { CommandDriver } from '../../helpers/commandDriver';
import { clearTestWorkspace, fakeContext, resetCompileTaskStore, testWorkspaceRoot } from '../../helpers/testProject';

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

	test('FLEX: Run SQLcl says there is nothing to connect to', async () => {
		const handler = await driver.register(ctx => registerRunSQLcli(projectInfos('FLEX'), 'dbFlux.run.SQLcl', 'sql', ctx));
		await handler();
		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual([...driver.run.infos, ...driver.run.warnings], ['dbFlux: no schema folders found under db/, nothing to connect to.']);
		assert.deepStrictEqual(terminalArgs(), []);
	});
});
