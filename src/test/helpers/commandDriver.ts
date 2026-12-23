import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { CompileTaskProvider } from '../../provider/CompileTaskProvider';
import { extensionRoot } from './paths';
import { waitUntil } from './testProject';

// A command driver for the level A tests of command handlers, and the problem matchers of package.json.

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
	infos: string[];
	terminals: { name: string, shellPath?: string, shellArgs?: string[] | string }[];
	// the commands the handler executed (runTask and the terminal commands are not listed)
	commands: string[];
}

export interface ICommandStubs {
	quickPick?: (items: vscode.QuickPickItem[] | string[], options?: vscode.QuickPickOptions) => unknown;
	inputBox?: (options?: vscode.InputBoxOptions) => string | undefined;
	// the provider runTask asks for the task (default: CompileTaskProvider)
	taskProvider?: (context: vscode.ExtensionContext) => vscode.TaskProvider;
	// the SQL clients the which checks find (default: sql and sqlplus); with any other list PATH holds only these
	clisOnPath?: string[];
	// the answer to an information or warning message with items (default: none, like closing it)
	messageAnswer?: (message: string, items: string[]) => string | undefined;
	// commands that are only recorded, never executed (e.g. dbFlux.reloadExtension, workbench.action.reloadWindow)
	skipCommands?: string[];
}

// Runs a command handler the way VS Code would: runTask asks the task provider for the task
// (it is recorded, never executed). Messages and terminals are recorded, quick picks and input boxes stubbed. The SQL clients on PATH do nothing, so the which checks pass.
export class CommandDriver {
	readonly run: ICommandRun = { tasks: [], errors: [], warnings: [], infos: [], terminals: [], commands: [] };
	private handler: ((...args: unknown[]) => unknown) | undefined;
	private readonly originals: Record<string, unknown> = {};
	private readonly binDir: string;

	constructor(private readonly context: vscode.ExtensionContext, stubs: ICommandStubs = {}) {
		this.binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-fake-cli-'));
		const clis = stubs.clisOnPath ?? ['sql', 'sqlplus'];
		for (const cli of clis) {
			fs.writeFileSync(path.join(this.binDir, cli), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
		}
		this.originals.PATH = process.env.PATH;
		// a real client elsewhere on PATH must not pass the which check
		process.env.PATH = stubs.clisOnPath === undefined ? `${this.binDir}${path.delimiter}${process.env.PATH}` : this.binDir;

		const commands = vscode.commands as any;
		const window = vscode.window as any;
		for (const [target, key] of [[commands, 'registerCommand'], [commands, 'executeCommand'], [window, 'showQuickPick'], [window, 'showInputBox'],
			[window, 'showErrorMessage'], [window, 'showWarningMessage'], [window, 'showInformationMessage'], [window, 'createTerminal']] as const) {
			this.originals[key] = target[key];
		}
		const executeCommand = this.originals.executeCommand as (...args: unknown[]) => Thenable<unknown>;

		commands.registerCommand = (_id: string, cb: (...args: unknown[]) => unknown) => { this.handler = cb; return { dispose: () => undefined }; };
		commands.executeCommand = async (id: string, ...args: unknown[]) => {
			if (id === 'workbench.action.tasks.runTask') {
				const provider = stubs.taskProvider ? stubs.taskProvider(this.context) : new CompileTaskProvider(this.context);
				this.run.tasks.push(...(await provider.provideTasks(new vscode.CancellationTokenSource().token) ?? []));
				return undefined;
			}
			if (id.startsWith('workbench.action.terminal')) {
				return undefined;
			}
			this.run.commands.push(id);
			if (stubs.skipCommands?.includes(id)) {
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
		const answer = (message: string, items: unknown[]) => stubs.messageAnswer && items.length > 0
			? stubs.messageAnswer(message, items.filter((i): i is string => typeof i === 'string')) : undefined;
		window.showWarningMessage = async (message: string, ...items: unknown[]) => { this.run.warnings.push(message); return answer(message, items); };
		window.showInformationMessage = async (message: string, ...items: unknown[]) => { this.run.infos.push(message); return answer(message, items); };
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
		for (const key of ['showQuickPick', 'showInputBox', 'showErrorMessage', 'showWarningMessage', 'showInformationMessage', 'createTerminal']) {
			window[key] = this.originals[key];
		}
		fs.rmSync(this.binDir, { recursive: true, force: true });
	}
}
