import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { CompileTaskProvider } from '../../provider/CompileTaskProvider';
import { extensionManifest } from './manifest';
import { waitUntil } from './testProject';

// A command driver for the level A tests of command handlers, and the problem matchers of package.json.

// the problem matcher of a compile task (package.json, contributes.problemMatchers)
export function problemMatcherRegexp(name: string): RegExp {
	const matcher = extensionManifest().contributes.problemMatchers.find((m: { name: string }) => m.name === name);
	return new RegExp(matcher.pattern[0].regexp, 'm');
}

export interface IMessages {
	errors: string[];
	warnings: string[];
	infos: string[];
	dispose(): void;
}

// Records the error, warning and information messages. answer gives the answer to a message with
// items (default: none, like closing it). CommandDriver uses it; a test that has to keep
// registerCommand (e.g. a view registering its own commands) uses it alone.
export function stubMessages(answer?: (message: string, items: string[]) => string | undefined): IMessages {
	const window = vscode.window as any;
	const originals = { showErrorMessage: window.showErrorMessage, showWarningMessage: window.showWarningMessage, showInformationMessage: window.showInformationMessage };
	const messages: IMessages = {
		errors: [], warnings: [], infos: [],
		dispose: () => Object.assign(window, originals),
	};
	const answerOf = (message: string, items: unknown[]) => answer && items.length > 0
		? answer(message, items.filter((i): i is string => typeof i === 'string')) : undefined;
	window.showErrorMessage = async (message: string, ...items: unknown[]) => { messages.errors.push(message); return answerOf(message, items); };
	window.showWarningMessage = async (message: string, ...items: unknown[]) => { messages.warnings.push(message); return answerOf(message, items); };
	window.showInformationMessage = async (message: string, ...items: unknown[]) => { messages.infos.push(message); return answerOf(message, items); };
	return messages;
}

// the terminal of Run SQLcl and Run SQL+: the connect string is only in its environment, because VS Code
// shows the arguments in a message when the client fails (#142)
export function clientTerminal(cli: string, connect: string): vscode.TerminalOptions {
	return {
		name: cli,
		shellPath: 'bash',
		shellArgs: ['-cl', `connect="$DBFLUX_CONNECT"; unset DBFLUX_CONNECT; ${cli} "$connect"`],
		env: { DBFLUX_CONNECT: connect },
	};
}

export interface ICommandRun {
	tasks: vscode.Task[];
	errors: string[];
	warnings: string[];
	infos: string[];
	terminals: vscode.TerminalOptions[];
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
	// the answer to a message with items (default: none, like closing it)
	messageAnswer?: (message: string, items: string[]) => string | undefined;
	// commands that are only recorded, never executed (e.g. dbFlux.reloadExtension, workbench.action.reloadWindow)
	skipCommands?: string[];
}

// Runs a command handler the way VS Code would: runTask asks the task provider for the task
// (it is recorded, never executed). Messages and terminals are recorded, quick picks and input boxes stubbed. The SQL clients on PATH do nothing, so the which checks pass.
export class CommandDriver {
	readonly run: ICommandRun;
	private readonly messages: IMessages;
	private handler: ((...args: unknown[]) => unknown) | undefined;
	private readonly originals: Record<string, unknown> = {};
	private readonly binDir: string;

	constructor(private readonly context: vscode.ExtensionContext, stubs: ICommandStubs = {}) {
		this.messages = stubMessages(stubs.messageAnswer);
		this.run = { tasks: [], errors: this.messages.errors, warnings: this.messages.warnings, infos: this.messages.infos, terminals: [], commands: [] };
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
			[window, 'createTerminal']] as const) {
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
		window.createTerminal = (options: vscode.TerminalOptions) => {
			this.run.terminals.push(options);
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
		for (const key of ['showQuickPick', 'showInputBox', 'createTerminal']) {
			window[key] = this.originals[key];
		}
		this.messages.dispose();
		fs.rmSync(this.binDir, { recursive: true, force: true });
	}
}
