import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { getProjectInfos } from '../../provider/AbstractBashTaskProvider';
import { CompileTaskProvider, registerCompileFileCommand } from '../../provider/CompileTaskProvider';
import { extensionRoot } from './paths';
import { dbFlowSqlnetSingle, levelAValues, packageSpecSource } from './fixtureProjects';
import { fakeContext, waitUntil } from './testProject';

// Fixtures and a command driver for the cells of Compile current File, Run trigger for current File,
// Compile selected Schemas and Run SQLcl / Run SQL+ (#43). The names are the ones the level C jobs
// install (test/c/jobs/*.env): MULTI demo_multi, FLEX 01_demo_flex_data / 02_demo_flex_app.

export const adminPwd = 'snapshot-admin-pwd';
export const appId = '18001';

export const multiPackagePath = 'db/demo_multi_app/sources/packages/demo_pkg.pks';
export const flexPackagePath = 'db/02_demo_flex_app/sources/packages/demo_pkg.pks';
export const setupFilePath = 'db/_setup/users/01_create_demo.sql';
export const staticJsPath = `static/f${appId}/src/js/demo.js`;
export const staticCssPath = `static/f${appId}/src/css/demo.css`;
export const staticImagePath = `static/f${appId}/src/img/logo.svg`;
export const pluginFilePath = `plugin/f${appId}/demo_plugin/src/demo_plugin.png`;
export const reportSqlPath = 'reports/exports/demo_multi_data_export.sql';

export const staticJsSource = 'function demoGreeting(name) {\n  var greeting = "Hello " + name;\n  return greeting;\n}\n';
export const staticCssSource = '.demo-region {\n  color: red;\n\n  margin: 0px;\n}\n';
export const staticImageSource = '<svg xmlns="http://www.w3.org/2000/svg"/>\n';
export const pluginFileSource = 'PNGDATA';
export const setupSource = 'create user demo identified by demo;\n';
export const reportSqlSource = 'select * from demo_data;\n';

// placeholder values of the cells in this file (WORKSPACE is the test workspace)
export function placeholderValues(root: string): Record<string, string> {
	return { WORKSPACE: root, TNS: levelAValues.tns, APP_PWD: levelAValues.appPwd, ADMIN_PWD: adminPwd };
}

const keep = (folder: string) => ({ [`${folder}/.gitkeep`]: '' });

// dbFlow SINGLE with an admin password, a static application and a plugin
export function dbFlowSqlnetSingleFull(): Record<string, string> {
	const single = dbFlowSqlnetSingle();
	return {
		...single,
		'apply.env': single['apply.env'] + `DB_ADMIN_PWD=${adminPwd}\n`,
		[setupFilePath]: setupSource,
		[staticJsPath]: staticJsSource,
		[staticCssPath]: staticCssSource,
		[staticImagePath]: staticImageSource,
		[pluginFilePath]: pluginFileSource,
	};
}

// dbFlow MULTI: three schemas, reached through the proxy demo_multi_depl
export function dbFlowSqlnetMulti(): Record<string, string> {
	return {
		'build.env': 'PROJECT=demo_multi\nPROJECT_MODE=MULTI\nDATA_SCHEMA=demo_multi_data\nLOGIC_SCHEMA=demo_multi_logic\nAPP_SCHEMA=demo_multi_app\nWORKSPACE=demo_multi\n',
		'apply.env': `DB_APP_USER=demo_multi_depl\nDB_APP_PWD=${levelAValues.appPwd}\nDB_ADMIN_USER=sys\nDB_TNS=${levelAValues.tns}\n`,
		...keep('db/demo_multi_data/tables'),
		...keep('db/demo_multi_logic/sources/packages'),
		[multiPackagePath]: packageSpecSource,
		[reportSqlPath]: reportSqlSource,
	};
}

// dbFlow FLEX: the schemas are the folders under db/, reached through the proxy demo_flex_depl
export function dbFlowSqlnetFlex(): Record<string, string> {
	return {
		'build.env': 'PROJECT=demo_flex\nPROJECT_MODE=FLEX\n',
		'apply.env': `DB_APP_USER=demo_flex_depl\nDB_APP_PWD=${levelAValues.appPwd}\nDB_ADMIN_USER=sys\nDB_TNS=${levelAValues.tns}\n`,
		...keep('db/01_demo_flex_data/tables'),
		[flexPackagePath]: packageSpecSource,
	};
}

// dbFlux SINGLE: the config lives in workspaceState and secrets, the files only hold the sources
export function dbFluxSqlnetSingle(root: string): { files: Record<string, string>, context: vscode.ExtensionContext } {
	return {
		files: { 'db/demo/sources/packages/demo_pkg.pks': packageSpecSource },
		context: fakeContext({
			dbFlux_mode: 'dbFlux',
			dbFlux_PROJECT: 'demo',
			dbFlux_PROJECT_MODE: 'SINGLE',
			dbFlux_APP_SCHEMA: 'demo',
			dbFlux_DB_APP_USER: 'demo',
			dbFlux_DB_ADMIN_USER: 'sys',
			dbFlux_DB_TNS: levelAValues.tns,
		}, { [`${root}|dbFlux_DB_APP_PWD`]: levelAValues.appPwd }),
	};
}

// the problem matcher of a compile task (package.json, contributes.problemMatchers)
export function problemMatcherRegexp(name: string): RegExp {
	const manifest = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8'));
	const matcher = manifest.contributes.problemMatchers.find((m: { name: string }) => m.name === name);
	return new RegExp(matcher.pattern[0].regexp, 'm');
}

export interface ICommandRun {
	tasks: vscode.Task[];
	errors: string[];
	warnings: string[];
	terminals: { name: string, shellPath?: string, shellArgs?: string[] | string }[];
}

export interface ICommandStubs {
	quickPick?: (items: vscode.QuickPickItem[] | string[], options?: vscode.QuickPickOptions) => unknown;
	inputBox?: (options?: vscode.InputBoxOptions) => string | undefined;
}

// Runs a command handler the way VS Code would: runTask asks a CompileTaskProvider for the task
// (it is recorded, never executed). The SQL clients on PATH do nothing, so the which checks pass.
export class CommandDriver {
	readonly run: ICommandRun = { tasks: [], errors: [], warnings: [], terminals: [] };
	private handler: ((...args: unknown[]) => unknown) | undefined;
	private readonly originals: Record<string, unknown> = {};
	private readonly binDir: string;

	constructor(private readonly context: vscode.ExtensionContext, stubs: ICommandStubs = {}) {
		this.binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-fake-cli-'));
		for (const cli of ['sql', 'sqlplus']) {
			fs.writeFileSync(path.join(this.binDir, cli), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
		}
		this.originals.PATH = process.env.PATH;
		process.env.PATH = `${this.binDir}${path.delimiter}${process.env.PATH}`;

		const commands = vscode.commands as any;
		const window = vscode.window as any;
		for (const [target, key] of [[commands, 'registerCommand'], [commands, 'executeCommand'], [window, 'showQuickPick'], [window, 'showInputBox'],
			[window, 'showErrorMessage'], [window, 'showWarningMessage'], [window, 'createTerminal']] as const) {
			this.originals[key] = target[key];
		}
		const executeCommand = this.originals.executeCommand as (...args: unknown[]) => Thenable<unknown>;

		commands.registerCommand = (_id: string, cb: (...args: unknown[]) => unknown) => { this.handler = cb; return { dispose: () => undefined }; };
		commands.executeCommand = async (id: string, ...args: unknown[]) => {
			if (id === 'workbench.action.tasks.runTask') {
				this.run.tasks.push(...(await new CompileTaskProvider(this.context).provideTasks() ?? []));
				return undefined;
			}
			if (id.startsWith('workbench.action.terminal')) {
				return undefined;
			}
			return executeCommand(id, ...args);
		};
		window.showQuickPick = async (items: any, options?: vscode.QuickPickOptions) => {
			const list = await items;
			return stubs.quickPick ? stubs.quickPick(list, options) : (options?.canPickMany ? [list[0]] : list[0]);
		};
		window.showInputBox = async (options?: vscode.InputBoxOptions) => stubs.inputBox ? stubs.inputBox(options) : options?.value;
		window.showErrorMessage = async (message: string) => { this.run.errors.push(message); return undefined; };
		window.showWarningMessage = async (message: string) => { this.run.warnings.push(message); return undefined; };
		window.createTerminal = (name: string, shellPath?: string, shellArgs?: string[] | string) => {
			this.run.terminals.push({ name, shellPath, shellArgs });
			return { show: () => undefined, dispose: () => undefined };
		};
	}

	// registers the command with the project infos of the context and returns its handler
	async register(register: (context: vscode.ExtensionContext) => Promise<vscode.Disposable> | vscode.Disposable): Promise<() => Promise<unknown>> {
		await register(this.context);
		const handler = this.handler!;
		return async () => handler();
	}

	// the handlers start their task after an un-awaited CLI check: wait for it
	async waitForTasks(count: number = 1): Promise<vscode.Task[]> {
		await waitUntil(() => this.run.tasks.length >= count, () => `expected ${count} task(s), errors: ${JSON.stringify(this.run.errors)}, warnings: ${JSON.stringify(this.run.warnings)}`);
		return this.run.tasks;
	}

	dispose(): void {
		process.env.PATH = this.originals.PATH as string;
		const commands = vscode.commands as any;
		const window = vscode.window as any;
		commands.registerCommand = this.originals.registerCommand;
		commands.executeCommand = this.originals.executeCommand;
		for (const key of ['showQuickPick', 'showInputBox', 'showErrorMessage', 'showWarningMessage', 'createTerminal']) {
			window[key] = this.originals[key];
		}
		fs.rmSync(this.binDir, { recursive: true, force: true });
	}
}

// runs Compile current File (or Run trigger for current File) on the open editor and returns its task
export async function compileFileCommandTask(context: vscode.ExtensionContext, commandKey: string = 'dbFlux.compileFile', stubs: ICommandStubs = {}): Promise<{ task: vscode.Task, run: ICommandRun }> {
	const driver = new CommandDriver(context, stubs);
	try {
		const handler = await driver.register(async ctx => registerCompileFileCommand(await getProjectInfos(ctx), ctx, commandKey));
		await handler();
		const tasks = await driver.waitForTasks();
		return { task: tasks[0], run: driver.run };
	} finally {
		driver.dispose();
	}
}
