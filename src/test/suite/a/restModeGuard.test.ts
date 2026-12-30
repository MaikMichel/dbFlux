import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { IProjectInfos, setProjectContextKeys } from '../../../provider/AbstractBashTaskProvider';
import { isRestMode, refuseInRestMode, restModeRefusalMessage } from '../../../helper/ModeGuard';
import { registerCompileFileCommand, registerRunSQLcli } from '../../../provider/CompileTaskProvider';
import { registerExecuteTestPackageCommand, registerExecuteTestPackageCommandWithCodeCoverage, registerExecuteTestsTaskCommand } from '../../../provider/TestTaskProvider';
import { registerEnableFlexModeCommand } from '../../../wizards/InitializeProjectWizard';
import { registerConvert2dbFLow } from '../../../provider/ConvertToDBFlow';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import * as utilities from '../../../helper/utilities';
import { ConfigurationManager } from '../../../helper/ConfigurationManager';
import { extensionManifest } from '../../helpers/manifest';
import { waitUntil } from '../../helpers/testProject';

// the workspace folder the test host has open (see runTest.ts)
function openWorkspaceRoot(): string {
	return vscode.workspace.workspaceFolders![0].uri.fsPath;
}

// commands that need a SQL*Net connection and are hidden and refused in REST projects
const SQLNET_ONLY_COMMANDS = [
	'dbFlux.runTriggerForCurrentFile',
	'dbFlux.addCustomTriggerRun',
	'dbFlux.executeTests',
	'dbFlux.executeTestPackage',
	'dbFlux.executeTestPackageWithCodeCoverage',
	'dbFlux.run.SQLcl',
	'dbFlux.run.SQLplus',
	'dbFlux.enableFlexMode',
	'dbFlux.convert.to.dbFlow',
];

function createProjectInfos(dbConnMode: string): IProjectInfos {
	return {
		projectName: 'project',
		projectMode: 'SINGLE',
		appSchema: 'app',
		logicSchema: '',
		dataSchema: '',
		dbAppUser: 'app',
		dbAppPwd: undefined,
		dbAdminUser: undefined,
		dbAdminPwd: undefined,
		dbTns: 'localhost:1521/freepdb1',
		isValid: true,
		isFlexMode: false,
		workspace: undefined,
		dbPasses: undefined,
		dbConnMode,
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

function fakeContext(): vscode.ExtensionContext {
	return {
		subscriptions: [],
		workspaceState: { get: () => undefined, update: async () => undefined, keys: () => [] },
		secrets: { get: async () => undefined, store: async () => undefined, delete: async () => undefined },
	} as any;
}

suite('REST mode guard', () => {
	test('detects a REST project only by its connection mode', () => {
		assert.strictEqual(isRestMode(createProjectInfos('REST')), true);
		assert.strictEqual(isRestMode(createProjectInfos('SQLNET')), false);
		assert.strictEqual(isRestMode(undefined), false);
	});

	test('every SQLNET-only command is disabled by !isRestMode in package.json', () => {
		const manifest = extensionManifest();
		for (const command of SQLNET_ONLY_COMMANDS) {
			const entry = manifest.contributes.commands.find((c: any) => c.command === command);
			assert.ok(entry, `${command} is contributed`);
			assert.ok(/(^|&&)\s*!isRestMode\s*(&&|$)/.test(entry.enablement), `${command} enablement: ${entry.enablement}`);
		}
	});

	suite('with stubbed UI', () => {
		const originals: Record<string, any> = {};
		let warnings: string[];
		let errors: string[];
		let prompts: number;
		let taskProviders: number;
		let runTasks: number;
		let terminals: number;
		let contextKeys: Record<string, any>;
		let handler: ((...args: any[]) => any) | undefined;
		let tmpDir: string;

		suiteSetup(async () => {
			tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-restguard-'));
			const testFile = path.join(tmpDir, 'db', 'app', 'tests', 'packages', 'test_pkg.pkb');
			fs.mkdirSync(path.dirname(testFile), { recursive: true });
			fs.writeFileSync(testFile, 'create or replace package body test_pkg is end;\n');
			// executeTestPackage reads the selection of the active editor
			await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(testFile));
		});

		suiteTeardown(async () => {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			fs.rmSync(tmpDir, { recursive: true, force: true });
		});

		setup(() => {
			warnings = [];
			errors = [];
			prompts = 0;
			taskProviders = 0;
			runTasks = 0;
			terminals = 0;
			contextKeys = {};
			handler = undefined;
			CompileTaskStore.getInstance().appPwd = undefined;
			CompileTaskStore.getInstance().adminUser = undefined;
			CompileTaskStore.getInstance().adminPwd = undefined;

			originals.showWarningMessage = vscode.window.showWarningMessage;
			originals.showErrorMessage = vscode.window.showErrorMessage;
			originals.showInputBox = vscode.window.showInputBox;
			originals.showQuickPick = vscode.window.showQuickPick;
			originals.registerCommand = vscode.commands.registerCommand;
			originals.executeCommand = vscode.commands.executeCommand;
			originals.registerTaskProvider = vscode.tasks.registerTaskProvider;
			originals.getWorkspaceRootPath = utilities.getWorkspaceRootPath;
			originals.getWorkingFile = utilities.getWorkingFile;
			originals.createTerminal = vscode.window.createTerminal;
			originals.getCliToUseForCompilation = ConfigurationManager.getCliToUseForCompilation;

			(vscode.window as any).showWarningMessage = async (msg: string) => { warnings.push(msg); return undefined; };
			(vscode.window as any).showErrorMessage = async (msg: string) => { errors.push(msg); return undefined; };
			// a cancelled prompt: the handler passed the guard and stops at the password / schema prompt
			(vscode.window as any).showInputBox = async () => { prompts++; return undefined; };
			(vscode.window as any).showQuickPick = async () => { prompts++; return undefined; };
			// capture the handler instead of registering it, so the tests don't depend on the activated extension
			(vscode.commands as any).registerCommand = (_id: string, cb: (...args: any[]) => any) => { handler = cb; return { dispose: () => undefined }; };
			(vscode.commands as any).executeCommand = async (id: string, ...args: any[]) => {
				if (id === 'workbench.action.tasks.runTask') {
					runTasks++;
					return undefined;
				}
				if (id === 'setContext') {
					contextKeys[args[0]] = args[1];
					return undefined;
				}
				return originals.executeCommand(id, ...args);
			};
			(vscode.tasks as any).registerTaskProvider = () => { taskProviders++; return { dispose: () => undefined }; };
			(utilities as any).getWorkspaceRootPath = () => tmpDir;
		});

		teardown(() => {
			fs.rmSync(path.join(openWorkspaceRoot(), 'db'), { recursive: true, force: true });
			(vscode.window as any).showWarningMessage = originals.showWarningMessage;
			(vscode.window as any).showErrorMessage = originals.showErrorMessage;
			(vscode.window as any).showInputBox = originals.showInputBox;
			(vscode.window as any).showQuickPick = originals.showQuickPick;
			(vscode.commands as any).registerCommand = originals.registerCommand;
			(vscode.commands as any).executeCommand = originals.executeCommand;
			(vscode.tasks as any).registerTaskProvider = originals.registerTaskProvider;
			(utilities as any).getWorkspaceRootPath = originals.getWorkspaceRootPath;
			(utilities as any).getWorkingFile = originals.getWorkingFile;
			(vscode.window as any).createTerminal = originals.createTerminal;
			(ConfigurationManager as any).getCliToUseForCompilation = originals.getCliToUseForCompilation;
		});

		function workingFile(relativePath: string) {
			(utilities as any).getWorkingFile = async () => `${tmpDir}/${relativePath}`;
		}

		const restRefused = () => warnings.filter(w => w.endsWith('is not available in REST mode.'));

		function assertRefused() {
			assert.strictEqual(restRefused().length, 1, `warnings: ${JSON.stringify(warnings)}`);
			assert.strictEqual(prompts, 0, 'no password, admin or schema prompt');
			assert.strictEqual(taskProviders, 0, 'no task provider registered');
			assert.strictEqual(runTasks, 0, 'no task started');
		}

		function assertNotRefused() {
			assert.deepStrictEqual(restRefused(), []);
		}

		test('refuseInRestMode shows the message only for REST', () => {
			assert.strictEqual(refuseInRestMode(createProjectInfos('SQLNET'), 'Feature'), false);
			assert.deepStrictEqual(warnings, []);
			assert.strictEqual(refuseInRestMode(createProjectInfos('REST'), 'Feature'), true);
			assert.deepStrictEqual(warnings, [restModeRefusalMessage('Feature')]);
			assert.strictEqual(warnings[0], 'dbFlux: Feature is not available in REST mode.');
		});

		test('setProjectContextKeys sets isRestMode', () => {
			setProjectContextKeys(createProjectInfos('REST'), fakeContext());
			assert.strictEqual(contextKeys.isRestMode, true);
			setProjectContextKeys(createProjectInfos('SQLNET'), fakeContext());
			assert.strictEqual(contextKeys.isRestMode, false);
		});

		// each case: register the handler for a project, run it, and tell whether it went past the guard
		const cases: { name: string, register: (p: IProjectInfos) => vscode.Disposable, file?: string }[] = [
			{ name: 'Run trigger for current File', register: p => registerCompileFileCommand(p, fakeContext(), 'dbFlux.runTriggerForCurrentFile'), file: 'db/app/tables/t.sql' },
			{ name: 'Execute utPLSQL tests', register: p => registerExecuteTestsTaskCommand(p, fakeContext()) },
			{ name: 'Execute utPLSQL test with current Package', register: p => registerExecuteTestPackageCommand(p, fakeContext()), file: 'db/app/tests/packages/test_pkg.pkb' },
			{ name: 'Execute utPLSQL code coverage for current Package', register: p => registerExecuteTestPackageCommandWithCodeCoverage(p, fakeContext()), file: 'db/app/tests/packages/test_pkg.pkb' },
			{ name: 'Run SQLcl', register: p => registerRunSQLcli(p, 'dbFlux.run.SQLcl', 'sql', fakeContext()) },
			{ name: 'Run SQL+', register: p => registerRunSQLcli(p, 'dbFlux.run.SQLplus', 'sqlplus', fakeContext()) },
			{ name: 'Compile current File in db/_setup', register: p => registerCompileFileCommand(p, fakeContext()), file: 'db/_setup/users/create_user.sql' },
		];

		for (const c of cases) {
			test(`${c.name}: REST refuses without building a task`, async () => {
				workingFile(c.file ?? 'db/app/tables/t.sql');
				c.register(createProjectInfos('REST'));
				await handler!();
				assertRefused();
			});

			test(`${c.name}: SQLNET passes the guard`, async () => {
				workingFile(c.file ?? 'db/app/tables/t.sql');
				// the SQL terminals list the schema folders of the opened workspace
				// (the real workspace VS Code has open; getWorkspaceRootPath is stubbed to tmpDir in this suite)
				fs.mkdirSync(path.join(openWorkspaceRoot(), 'db', 'app'), { recursive: true });
				c.register(createProjectInfos('SQLNET'));
				await handler!();
				assertNotRefused();
				// it went on to ask for the password, admin user or schema
				assert.ok(prompts > 0, 'prompted for a password or schema');
			});
		}

		// SQLNET with answered prompts: the command gets all the way to its task (or terminal).
		// The CLI is stubbed to bash, so the `which` check passes on every machine (no Oracle client needed on CI).
		function answerPrompts() {
			(vscode.window as any).showInputBox = async () => { prompts++; return 'secret'; };
			(vscode.window as any).showQuickPick = async (items: any, options?: vscode.QuickPickOptions) => {
				prompts++;
				const list = await items;
				return options?.canPickMany ? [list[0]] : list[0];
			};
			(vscode.window as any).createTerminal = () => {
				terminals++;
				return { show: () => undefined, sendText: () => undefined, dispose: () => undefined };
			};
			(ConfigurationManager as any).getCliToUseForCompilation = () => 'bash';
		}

		// the handlers start their task after an un-awaited CLI check, so wait for it
		const waitFor = (condition: () => boolean, what: string) => waitUntil(condition, () => `${what} (warnings: ${JSON.stringify(warnings)}, errors: ${JSON.stringify(errors)})`);

		// the files and folders the SQLNET paths read: schema folders of the opened workspace,
		// the working file and the package folder below the stubbed workspace root
		function writeSqlnetProject(file: string) {
			fs.mkdirSync(path.join(openWorkspaceRoot(), 'db', 'app', 'sources', 'packages'), { recursive: true });
			fs.mkdirSync(path.join(tmpDir, 'db', 'app', 'sources', 'packages'), { recursive: true });
			fs.writeFileSync(path.join(tmpDir, 'db', 'app', 'sources', 'packages', 'app_pkg.pkb'), 'create or replace package body app_pkg is end;\n');
			fs.mkdirSync(path.dirname(path.join(tmpDir, file)), { recursive: true });
			if (!fs.existsSync(path.join(tmpDir, file))) {
				fs.writeFileSync(path.join(tmpDir, file), 'select 1 from dual;\n');
			}
		}

		for (const c of cases.filter(c => !c.name.startsWith('Run SQL'))) {
			test(`${c.name}: SQLNET with answered prompts starts its task`, async () => {
				const file = c.file ?? 'db/app/tables/t.sql';
				writeSqlnetProject(file);
				workingFile(file);
				answerPrompts();
				c.register(createProjectInfos('SQLNET'));
				await handler!();
				await waitFor(() => runTasks === 1, 'one task started');
				assertNotRefused();
				// #54: the providers are registered once at activation, the command only submits a run request
				assert.strictEqual(taskProviders, 0, 'the command registers no task provider');
				assert.deepStrictEqual(errors, []);
			});
		}

		for (const c of cases.filter(c => c.name.startsWith('Run SQL'))) {
			test(`${c.name}: SQLNET with answered prompts opens its terminal`, async () => {
				writeSqlnetProject('db/app/tables/t.sql');
				workingFile('db/app/tables/t.sql');
				answerPrompts();
				c.register(createProjectInfos('SQLNET'));
				await handler!();
				await waitFor(() => terminals === 1, 'one terminal opened');
				assertNotRefused();
				assert.deepStrictEqual(errors, []);
			});
		}

		test('Compile current File outside db/_setup still runs in REST', async () => {
			workingFile('db/app/tables/t.sql');
			registerCompileFileCommand(createProjectInfos('REST'), fakeContext());
			await handler!();
			assertNotRefused();
			// it asks for the API key
			assert.strictEqual(prompts, 1);
		});

		test('Enable FlexMode: REST refuses', async () => {
			const projectInfos = createProjectInfos('REST');
			registerEnableFlexModeCommand(projectInfos, fakeContext());
			await handler!();
			assertRefused();
			assert.deepStrictEqual(errors, []);
		});

		test('Enable FlexMode: SQLNET passes the guard', async () => {
			// already FLEX, so the handler stops right after the guard with its own message
			const projectInfos = createProjectInfos('SQLNET');
			projectInfos.isFlexMode = true;
			registerEnableFlexModeCommand(projectInfos, fakeContext());
			await handler!();
			assertNotRefused();
			assert.deepStrictEqual(errors, ['dbFlux: FlexMode allready set!']);
		});

		test('Convert Project to dbFlow: REST refuses without writing files', async () => {
			registerConvert2dbFLow(createProjectInfos('REST'), 'dbFlux.convert.to.dbFlow');
			await handler!();
			assertRefused();
			assert.ok(!fs.existsSync(path.join(tmpDir, 'build.env')));
			assert.ok(!fs.existsSync(path.join(tmpDir, 'apply.env')));
		});

		test('Convert Project to dbFlow: SQLNET builds the task', async () => {
			registerConvert2dbFLow(createProjectInfos('SQLNET'), 'dbFlux.convert.to.dbFlow');
			await handler!();
			assertNotRefused();
			assert.ok(fs.existsSync(path.join(tmpDir, 'build.env')));
			assert.ok(fs.existsSync(path.join(tmpDir, 'apply.env')));
			assert.strictEqual(taskProviders, 0, 'the command registers no task provider');
			assert.strictEqual(runTasks, 1);
		});
	});
});
