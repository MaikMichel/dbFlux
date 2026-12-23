import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { getProjectInfos, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerAddSchemaCommand, registerAddWorkspaceCommand } from '../../../provider/AddFolderCommands';
import { registerConvert2dbFLow } from '../../../provider/ConvertToDBFlow';
import { registerCreateDBFlowProject } from '../../../provider/GenerateDBFlowProjectProvider';
import { registerSetSchemaPassword } from '../../../provider/SetSchemaPassword';
import { registerResetPasswordCommand } from '../../../wizards/InitializeProjectWizard';
import { registerConfigureProject } from '../../../ui/DBFluxConfigPanel';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFlowEnvFiles, fixtureProjects, ProjectMode } from '../../helpers/fixtureProjects';
import { FakeWebviews } from '../../helpers/fakeWebview';
import { extensionRoot } from '../../helpers/paths';
import { clearTestWorkspace, fakeContext, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// #45: every command package.json hides in a mode refuses there at runtime as well, without building a task
// (keybindings and executeCommand bypass enablement). The REST refusals (#41) are run in restModeGuard.test.ts.

// the context keys that hide a command in a project mode, connection mode or dbFlux/dbFlow mode
const modeKeys = ['isRestMode', 'isSingleMode', 'isDbFlowFlexMode', 'isDBFluxMode', 'dbLockEnabled'];

// every command whose enablement (or command palette when) uses a mode key, and where its refusal is tested
const gatedCommands: Record<string, string> = {
	'dbFlux.runTriggerForCurrentFile': 'REST: restModeGuard.test.ts',
	'dbFlux.executeTests': 'REST: restModeGuard.test.ts',
	'dbFlux.executeTestPackage': 'REST: restModeGuard.test.ts',
	'dbFlux.executeTestPackageWithCodeCoverage': 'REST: restModeGuard.test.ts',
	'dbFlux.run.SQLcl': 'REST: restModeGuard.test.ts',
	'dbFlux.run.SQLplus': 'REST: restModeGuard.test.ts',
	'dbFlux.enableFlexMode': 'REST and FLEX: restModeGuard.test.ts',
	'dbFlux.convert.to.dbFlow': 'REST: restModeGuard.test.ts, dbFlow project: here',
	'dbFlux.setSchemaPassword': 'SINGLE: here',
	'dbFlux.addWorkspace': 'SINGLE and MULTI: here',
	'dbFlux.addSchema': 'SINGLE and MULTI: here',
	'dbFlux.resetPassword': 'dbFlux project: here',
	'dbFlux.removeConfiguration': 'dbFlow project: not registered (reloadExtension.test.ts)',
	'dbFlux.lockCurrentFile': 'dbLock disabled: not registered (reloadExtension.test.ts)',
	'dbFlux.unlockCurrentFile': 'dbLock disabled: not registered (reloadExtension.test.ts)',
	'dbFlux.refreshLockedFiles': 'dbLock disabled: not registered (reloadExtension.test.ts)',
	// hidden from the command palette only
	'dbFlux.configureProject': 'dbFlow project: here',
	'dbFlux.configure.dbFlow.Project': 'dbFlux project: here',
};

function manifest(): any {
	return JSON.parse(fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8'));
}

function usesModeKey(clause: string | undefined): boolean {
	return modeKeys.some(key => new RegExp(`(^|[^\\w])${key}([^\\w]|$)`).test(clause ?? ''));
}

suite('Mode refusals', () => {
	test('every command package.json hides by mode has a refusal test', () => {
		const m = manifest();
		const gated = new Set<string>();
		for (const c of m.contributes.commands) {
			if (usesModeKey(c.enablement)) {
				gated.add(c.command);
			}
		}
		for (const item of m.contributes.menus.commandPalette) {
			if (usesModeKey(item.when)) {
				gated.add(item.command);
			}
		}
		assert.deepStrictEqual([...gated].sort(), Object.keys(gatedCommands).sort());
	});

	suite('handlers', () => {
		let driver: CommandDriver;
		let prompts: number;
		let picked: unknown;
		let secrets: Record<string, string>;
		let context: vscode.ExtensionContext;
		let webviews: FakeWebviews;

		function newDriver(state: Record<string, unknown>) {
			context = fakeContext(state, secrets);
			driver = new CommandDriver(context, {
				quickPick: items => { prompts++; picked = items[0]; return items[0]; },
				inputBox: () => { prompts++; return 'secret'; },
			});
		}

		setup(() => {
			clearTestWorkspace();
			resetCompileTaskStore();
			prompts = 0;
			secrets = {};
			webviews = new FakeWebviews();
			newDriver({});
		});

		teardown(() => {
			driver.dispose();
			webviews.dispose();
			clearTestWorkspace();
			resetCompileTaskStore();
		});

		// a dbFlow SQLNET project of the mode with its schema folders
		async function project(mode: ProjectMode): Promise<IProjectInfos> {
			const root = testWorkspaceRoot();
			const files: Record<string, string> = dbFlowEnvFiles(mode);
			for (const folder of fixtureProjects[mode].schemaFolders) {
				files[`db/${folder}/tables/.gitkeep`] = '';
			}
			writeProjectFiles(root, files);
			return getProjectInfos(context);
		}

		// a dbFlux project of the mode (workspaceState, no build.env)
		function dbFluxProject(mode: ProjectMode) {
			driver.dispose();
			newDriver(fixtureProjects[mode].dbFluxState);
		}

		function assertRefused(warning: string) {
			assert.deepStrictEqual(driver.run.warnings, [warning]);
			assert.strictEqual(prompts, 0, 'no prompt');
			assert.deepStrictEqual(driver.run.tasks, [], 'no task built');
			assert.deepStrictEqual(webviews.panels, [], 'no panel opened');
		}

		test('Set Schema Password: SINGLE refuses without asking or storing a password', async () => {
			const infos = await project('SINGLE');
			const handler = await driver.register(ctx => registerSetSchemaPassword(infos, ctx));
			await handler();
			assertRefused('dbFlux: Set Schema Password is not available in SINGLE mode.');
			assert.deepStrictEqual(secrets, {});
		});

		for (const mode of ['MULTI', 'FLEX'] as ProjectMode[]) {
			test(`Set Schema Password: ${mode} stores the secret of the picked schema`, async () => {
				const infos = await project(mode);
				const handler = await driver.register(ctx => registerSetSchemaPassword(infos, ctx));
				await handler();
				assert.deepStrictEqual(driver.run.warnings, []);
				assert.strictEqual(prompts, 2, 'schema and password');
				assert.ok(fixtureProjects[mode].schemaFolders.includes(picked as string), `picked ${picked}`);
				const schema = (picked as string).replace(/^[\d_]+/, '');
				assert.deepStrictEqual(secrets, { [`${testWorkspaceRoot()}|dbFlux_${schema}_PWD`]: 'secret' });
			});
		}

		for (const mode of ['SINGLE', 'MULTI'] as ProjectMode[]) {
			test(`Add Workspace: ${mode} refuses without a prompt`, async () => {
				const infos = await project(mode);
				const handler = await driver.register(() => registerAddWorkspaceCommand(infos));
				await handler();
				assertRefused('dbFlux: You have to set Project Mode to "FLEX" to add a Workspace');
			});

			test(`Add Schema: ${mode} refuses without a prompt or a new folder`, async () => {
				const infos = await project(mode);
				const before = fs.readdirSync(path.join(testWorkspaceRoot(), 'db')).sort();
				const handler = await driver.register(ctx => registerAddSchemaCommand(infos, ctx));
				await handler();
				assertRefused('dbFlux: You have to set Project Mode to "FLEX" to add a Schema');
				assert.deepStrictEqual(fs.readdirSync(path.join(testWorkspaceRoot(), 'db')).sort(), before);
			});
		}

		test('Convert Project to dbFlow: a dbFlow project refuses without touching build.env and apply.env', async () => {
			const infos = await project('SINGLE');
			const root = testWorkspaceRoot();
			const envFiles = dbFlowEnvFiles('SINGLE');
			const handler = await driver.register(() => registerConvert2dbFLow(infos, 'dbFlux.convert.to.dbFlow'));
			await handler();
			assertRefused('dbFlux: Convert Project to dbFlow is not available in a dbFlow project.');
			assert.strictEqual(fs.readFileSync(path.join(root, 'build.env'), 'utf8'), envFiles['build.env']);
			assert.strictEqual(fs.readFileSync(path.join(root, 'apply.env'), 'utf8'), envFiles['apply.env']);
		});

		test('Reset password: a dbFlux project refuses and keeps the session passwords', async () => {
			dbFluxProject('SINGLE');
			CompileTaskStore.getInstance().appPwd = 'cached';
			const handler = await driver.register(ctx => registerResetPasswordCommand(ctx));
			await handler();
			assertRefused('dbFlux: Reset password is not available in a dbFlux project.');
			assert.strictEqual(CompileTaskStore.getInstance().appPwd, 'cached');
		});

		test('Reset password: a dbFlow project clears the session passwords', async () => {
			await project('SINGLE');
			CompileTaskStore.getInstance().appPwd = 'cached';
			const handler = await driver.register(ctx => registerResetPasswordCommand(ctx));
			await handler();
			assert.strictEqual(CompileTaskStore.getInstance().appPwd, undefined);
			assert.deepStrictEqual(driver.run.warnings, []);
		});

		test('Configure Project structure (dbFlux): a dbFlow project refuses without opening the panel', async () => {
			await project('SINGLE');
			const handler = await driver.register(ctx => registerConfigureProject('dbFlux.configureProject', ctx));
			await handler();
			assertRefused('dbFlux: Configure Project structure (dbFlux) is not available in a dbFlow project.');
		});

		test('Configure Project structure (dbFlux): a dbFlux project opens the panel', async () => {
			dbFluxProject('SINGLE');
			const handler = await driver.register(ctx => registerConfigureProject('dbFlux.configureProject', ctx));
			await handler();
			assert.deepStrictEqual(driver.run.warnings, []);
			assert.strictEqual(webviews.panels.length, 1);
		});

		test('Configure Project structure (dbFlow): a dbFlux project refuses without opening the panel', async () => {
			dbFluxProject('SINGLE');
			const handler = await driver.register(ctx => registerCreateDBFlowProject('dbFlux.configure.dbFlow.Project', ctx));
			await handler();
			assertRefused('dbFlux: Configure Project structure (dbFlow) is not available in a dbFlux project.');
		});

		test('Initialize Project structure (dbFlow) is not refused in a dbFlux project', async () => {
			dbFluxProject('SINGLE');
			const handler = await driver.register(ctx => registerCreateDBFlowProject('dbFlux.initialize.dbFlow.Project', ctx));
			await handler();
			assert.deepStrictEqual(driver.run.warnings, []);
			assert.strictEqual(webviews.panels.length, 1);
		});
	});
});
