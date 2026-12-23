import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { getSchemaFolders, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerRunSQLcli } from '../../../provider/CompileTaskProvider';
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
	const originals: Record<string, any> = {};
	let infos: string[];
	let errors: string[];
	let pickedFrom: string[][];
	let terminalArgs: string[][];
	let handler: ((...args: any[]) => any) | undefined;

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		infos = [];
		errors = [];
		pickedFrom = [];
		terminalArgs = [];
		handler = undefined;
		for (const key of ['showInformationMessage', 'showWarningMessage', 'showErrorMessage', 'showQuickPick', 'createTerminal']) {
			originals[key] = (vscode.window as any)[key];
		}
		originals.registerCommand = vscode.commands.registerCommand;
		originals.executeCommand = vscode.commands.executeCommand;

		(vscode.window as any).showInformationMessage = async (msg: string) => { infos.push(msg); return undefined; };
		(vscode.window as any).showWarningMessage = async (msg: string) => { infos.push(msg); return undefined; };
		(vscode.window as any).showErrorMessage = async (msg: string) => { errors.push(msg); return undefined; };
		// pick the last schema, so MULTI shows it really offered all of them
		(vscode.window as any).showQuickPick = async (items: any) => {
			const list = await items;
			pickedFrom.push(list.map((item: vscode.QuickPickItem) => item.description));
			return list[list.length - 1];
		};
		(vscode.window as any).createTerminal = (_name: string, _shell: string, args: string[]) => {
			terminalArgs.push(args);
			return { show: () => undefined, dispose: () => undefined };
		};
		(vscode.commands as any).registerCommand = (_id: string, cb: (...args: any[]) => any) => { handler = cb; return { dispose: () => undefined }; };
		(vscode.commands as any).executeCommand = async (id: string, ...args: any[]) =>
			id === 'workbench.action.terminal.focus' ? undefined : originals.executeCommand(id, ...args);
	});

	teardown(() => {
		for (const key of ['showInformationMessage', 'showWarningMessage', 'showErrorMessage', 'showQuickPick', 'createTerminal']) {
			(vscode.window as any)[key] = originals[key];
		}
		(vscode.commands as any).registerCommand = originals.registerCommand;
		(vscode.commands as any).executeCommand = originals.executeCommand;
		resetCompileTaskStore();
		clearTestWorkspace();
	});

	test('getSchemaFolders returns no folders instead of throwing', () => {
		assert.ok(!fs.existsSync(path.join(testWorkspaceRoot(), 'db')));
		assert.deepStrictEqual(getSchemaFolders(path.join(testWorkspaceRoot(), 'db')), []);
	});

	test('SINGLE: Run SQLcl connects as DB_APP_USER with the app schema', async () => {
		registerRunSQLcli(projectInfos('SINGLE'), 'dbFlux.run.SQLcl', 'sql', fakeContext());
		await handler!();
		assert.deepStrictEqual(errors, []);
		assert.deepStrictEqual(terminalArgs, [['-cl', 'sql "$1"', 'sql', 'demo/"secret"@localhost:1521/freepdb1']]);
	});

	test('MULTI: Run SQL+ offers the configured schemas and connects through the proxy user', async () => {
		registerRunSQLcli(projectInfos('MULTI'), 'dbFlux.run.SQLplus', 'sqlplus', fakeContext());
		await handler!();
		assert.deepStrictEqual(errors, []);
		assert.deepStrictEqual(pickedFrom, [['db/demo_data', 'db/demo_logic', 'db/demo_app']]);
		assert.deepStrictEqual(terminalArgs, [['-cl', 'sqlplus "$1"', 'sqlplus', 'demo_depl[demo_app]/"secret"@localhost:1521/freepdb1']]);
	});

	test('FLEX: Run SQLcl says there is nothing to connect to', async () => {
		registerRunSQLcli(projectInfos('FLEX'), 'dbFlux.run.SQLcl', 'sql', fakeContext());
		await handler!();
		assert.deepStrictEqual(errors, []);
		assert.deepStrictEqual(infos, ['dbFlux: no schema folders found under db/, nothing to connect to.']);
		assert.deepStrictEqual(terminalArgs, []);
	});
});
