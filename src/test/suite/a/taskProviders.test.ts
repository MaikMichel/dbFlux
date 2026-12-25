import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { getProjectInfos, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerCompileFileCommand, registerCompileSchemasCommand } from '../../../provider/CompileTaskProvider';
import { registerExecuteTestPackageCommand, registerExecuteTestPackageCommandWithCodeCoverage, registerExecuteTestsTaskCommand } from '../../../provider/TestTaskProvider';
import { registerExportAPEXCommand, registerExportAPEXPluginCommand } from '../../../provider/ExportTaskProvider';
import { registerExportRESTCommand } from '../../../provider/RestTaskProvider';
import { registerExportCurrentStaticFileCommand, registerExportStaticFilesCommand } from '../../../provider/ExportStaticFilesProvider';
import { registerExportCurrentPluginFileCommand, registerExportPluginFilesCommand } from '../../../provider/ExportPluginFilesProvider';
import { registerRemoveCurrentStaticFileCommand } from '../../../provider/RemoveStaticFileProvider';
import { registerConvert2dbFLow } from '../../../provider/ConvertToDBFlow';
import { registerTaskProviders } from '../../../provider/TaskProviders';
import { State } from '../../../provider/GenerateDBFlowProjectProvider';
import * as requests from '../../../stores/TaskRunRequest';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { TestTaskStore } from '../../../stores/TestTaskStore';
import { dbFluxSecrets, fixtureProjects, packageSpecPath } from '../../helpers/fixtureProjects';
import { captureTaskProviders, provideAll, providerPluginFilePath, providerProject, providerStaticFilePath, providerTestPackageBodyPath, providerTypes } from '../../helpers/taskProviders';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// Issue #54: one dbFlux task provider per type, registered once at activation.
// A command fills the run request of its provider type and runs the task; the provider takes the request in provideTasks.

suite('Level A: one task provider per type', () => {
	let capture: ReturnType<typeof captureTaskProviders>;
	let context: vscode.ExtensionContext;

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		TestTaskStore.getInstance().selectedSchemas = undefined;
		capture = captureTaskProviders();
		context = fakeContext();
		registerTaskProviders(context);
	});

	teardown(async () => {
		capture.restore();
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	function providerOf(type: string): vscode.TaskProvider {
		const found = capture.registered.filter(r => r.provider.constructor.name === type);
		assert.strictEqual(found.length, 1, `one ${type}`);
		return found[0].provider;
	}

	test('registerTaskProviders registers each provider type once, as dbFlux, disposed with the context', () => {
		assert.deepStrictEqual(capture.registered.map(r => r.provider.constructor.name).sort(), providerTypes);
		assert.ok(capture.registered.every(r => r.type === 'dbFlux'));
		assert.strictEqual(context.subscriptions.length, providerTypes.length);
	});

	test('without a run request no provider returns a task', async () => {
		writeProjectFiles(testWorkspaceRoot(), providerProject());
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		// a stale value in a store must not bring a task back
		CompileTaskStore.getInstance().selectedSchemas = ['db/demo'];
		TestTaskStore.getInstance().selectedSchemas = ['db/demo'];
		assert.deepStrictEqual((await provideAll(capture.registered)).map(t => t.name), []);
	});

	test('a request the task run did not take is dropped', async () => {
		writeProjectFiles(testWorkspaceRoot(), providerProject());
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		const executeCommand = vscode.commands.executeCommand;
		// VS Code doesn't ask the providers, e.g. while the tasks are not reconnected yet
		(vscode.commands as any).executeCommand = async () => undefined;
		try {
			await requests.convertToDBFlowRequest.run({});
		} finally {
			(vscode.commands as any).executeCommand = executeCommand;
		}
		assert.deepStrictEqual((await provideAll(capture.registered)).map(t => t.name), []);
	});

	test('a run that ends late does not drop the request of the next run', async () => {
		writeProjectFiles(testWorkspaceRoot(), providerProject());
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		const executeCommand = vscode.commands.executeCommand;
		let endFirstRun: () => void = () => undefined;
		let first: Promise<unknown> = Promise.resolve();
		let found: string[] = [];
		// the first runTask ends late, the second asks the providers only after that
		const runTasks = [
			() => new Promise<void>(resolve => { endFirstRun = resolve; }),
			async () => {
				await first;
				found = (await provideAll(capture.registered)).map(t => t.name);
			},
		];
		(vscode.commands as any).executeCommand = () => runTasks.shift()!();
		try {
			first = requests.convertToDBFlowRequest.run({});
			const second = requests.convertToDBFlowRequest.run({});
			endFirstRun();
			await second;
		} finally {
			(vscode.commands as any).executeCommand = executeCommand;
		}
		assert.deepStrictEqual(found, ['convert2dbFlow']);
	});

	const cases: { type: string, task: string, submit: () => void, file?: string }[] = [
		{ type: 'CompileTaskProvider', task: 'compileFile', submit: () => requests.compileFileRequest.submit({ onlyTrigger: false }) },
		{ type: 'CompileSchemasProvider', task: 'compileSchemas', submit: () => {
			CompileTaskStore.getInstance().selectedSchemas = ['db/demo'];
			requests.compileSchemasRequest.submit({ compileOption: 'Invalid' });
		} },
		{ type: 'TestTaskProvider', task: 'executeTests', submit: () => {
			TestTaskStore.getInstance().selectedSchemas = ['db/demo'];
			requests.testRequest.submit({ mode: 'executeTests' });
		} },
		{ type: 'ExportTaskProvider', task: 'exportAPEX', submit: () => requests.exportAPEXRequest.submit({ appFolder: 'apex/f100' }) },
		{ type: 'ExportTaskPluginProvider', task: 'exportAPEXPlugin', submit: () => requests.exportAPEXPluginRequest.submit({ pluginFolder: 'plugin/f100/myplug' }) },
		{ type: 'RestTaskProvider', task: 'exportREST', submit: () => requests.exportRESTRequest.submit({ restModule: 'rest/modules/api' }) },
		{ type: 'ExportDBSchemaProvider', task: 'exportSchema', submit: () => requests.exportSchemaRequest.submit({ schemaName: 'demo', schemaNameNew: 'demo' }) },
		{ type: 'ExportDBObjectProvider', task: 'exportObject', submit: () => requests.exportObjectRequest.submit({ schemaName: 'demo', schemaNameNew: 'demo' }) },
		{ type: 'ExportStaticFilesProvider', task: 'exportStaticFiles', submit: () => requests.exportStaticFilesRequest.submit({ appFolder: 'apex/f100' }) },
		{ type: 'ExportCurrentStaticFileProvider', task: 'exportCurrentStaticFile', submit: () => requests.exportCurrentStaticFileRequest.submit({}), file: providerStaticFilePath },
		{ type: 'ExportPluingFilesProvider', task: 'exportPluginFiles', submit: () => requests.exportPluginFilesRequest.submit({ pluginFolder: 'plugin/f100/myplug' }) },
		{ type: 'ExportCurrentPluginFileProvider', task: 'exportCurrentPluginFile', submit: () => requests.exportCurrentPluginFileRequest.submit({}), file: providerPluginFilePath },
		{ type: 'RemoveStaticFileProvider', task: 'removeCurrentStaticFile', submit: () => requests.removeStaticFileRequest.submit({}), file: providerStaticFilePath },
		{ type: 'ConvertToDBFlowProvider', task: 'convert2dbFlow', submit: () => requests.convertToDBFlowRequest.submit({}) },
		{ type: 'GenerateDBFlowProjectProvider', task: 'createDBFlow', submit: () => requests.createDBFlowRequest.submit({ state: { projectName: 'demo' } as State }) },
	];

	for (const c of cases) {
		test(`${c.type}: a run request gives one ${c.task} task, once`, async () => {
			writeProjectFiles(testWorkspaceRoot(), providerProject());
			await openInEditor(testWorkspaceRoot(), c.file ?? packageSpecPath);
			c.submit();

			assert.deepStrictEqual((await provideAll(capture.registered)).map(t => t.name), [c.task], 'only the requested task');
			assert.deepStrictEqual(await provideTasksOf(providerOf(c.type)), [], 'the request is taken');
		});
	}

	async function provideTasksOf(provider: vscode.TaskProvider): Promise<string[]> {
		return ((await provider.provideTasks(new vscode.CancellationTokenSource().token)) ?? []).map(t => t.name);
	}
});

suite('Level A: commands run their task through the registered providers', () => {
	const originals: Record<string, any> = {};
	let capture: ReturnType<typeof captureTaskProviders>;
	let handler: ((...args: any[]) => any) | undefined;
	let runs: { label: string, found: string[] }[];
	let errors: string[];
	let binDir: string;

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		capture = captureTaskProviders();
		registerTaskProviders(fakeContext());
		runs = [];
		errors = [];
		handler = undefined;

		// a SQL client on PATH that does nothing, so the `which` checks pass without an Oracle client
		binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-fake-cli-'));
		for (const cli of ['sql', 'sqlplus']) {
			fs.writeFileSync(path.join(binDir, cli), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
		}
		originals.PATH = process.env.PATH;
		process.env.PATH = `${binDir}${path.delimiter}${process.env.PATH}`;

		originals.registerCommand = vscode.commands.registerCommand;
		originals.executeCommand = vscode.commands.executeCommand;
		originals.showQuickPick = vscode.window.showQuickPick;
		originals.showInputBox = vscode.window.showInputBox;
		originals.showErrorMessage = vscode.window.showErrorMessage;
		(vscode.commands as any).registerCommand = (_id: string, cb: (...args: any[]) => any) => { handler = cb; return { dispose: () => undefined }; };
		// what VS Code does for runTask: ask every registered provider and run the task with that label
		(vscode.commands as any).executeCommand = async (id: string, ...args: any[]) => {
			if (id === 'workbench.action.tasks.runTask') {
				runs.push({ label: args[0], found: (await provideAll(capture.live())).map(t => `dbFlux: ${t.name}`) });
				return undefined;
			}
			return originals.executeCommand(id, ...args);
		};
		(vscode.window as any).showQuickPick = async (items: any, options?: vscode.QuickPickOptions) => {
			const list = await items;
			return options?.canPickMany ? [list[0]] : list[0];
		};
		(vscode.window as any).showInputBox = async () => 'secret';
		(vscode.window as any).showErrorMessage = async (msg: string) => { errors.push(msg); return undefined; };
	});

	teardown(async () => {
		capture.restore();
		process.env.PATH = originals.PATH;
		fs.rmSync(binDir, { recursive: true, force: true });
		(vscode.commands as any).registerCommand = originals.registerCommand;
		(vscode.commands as any).executeCommand = originals.executeCommand;
		(vscode.window as any).showQuickPick = originals.showQuickPick;
		(vscode.window as any).showInputBox = originals.showInputBox;
		(vscode.window as any).showErrorMessage = originals.showErrorMessage;
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	// the handlers start their task after an un-awaited CLI check, so wait for it
	const waitFor = (condition: () => boolean, what: string) => waitUntil(condition, () => `${what} (errors: ${JSON.stringify(errors)})`);

	type Register = (p: IProjectInfos, context: vscode.ExtensionContext) => vscode.Disposable;
	// dbFlux: a dbFlux project (workspaceState, no build.env/apply.env); Convert refuses a dbFlow project (#45)
	const commandCases: { name: string, task: string, register: Register, file?: string, dbFlux?: boolean }[] = [
		{ name: 'Compile current File', task: 'compileFile', register: (p, ctx) => registerCompileFileCommand(p, ctx) },
		{ name: 'Run trigger for current File', task: 'compileFile', register: (p, ctx) => registerCompileFileCommand(p, ctx, 'dbFlux.runTriggerForCurrentFile') },
		{ name: 'Compile Schemas', task: 'compileSchemas', register: (p, ctx) => registerCompileSchemasCommand(p, ctx) },
		{ name: 'Execute utPLSQL tests', task: 'executeTests', register: (p, ctx) => registerExecuteTestsTaskCommand(p, ctx) },
		{ name: 'Execute utPLSQL test with current Package', task: 'executeTestPackage', register: (p, ctx) => registerExecuteTestPackageCommand(p, ctx), file: providerTestPackageBodyPath },
		{ name: 'Execute utPLSQL code coverage', task: 'executeTestPackageWithCodeCoverage', register: (p, ctx) => registerExecuteTestPackageCommandWithCodeCoverage(p, ctx), file: providerTestPackageBodyPath },
		{ name: 'Export APEX Application', task: 'exportAPEX', register: (p, ctx) => registerExportAPEXCommand(p, ctx) },
		{ name: 'Export APEX Plugin', task: 'exportAPEXPlugin', register: (p, ctx) => registerExportAPEXPluginCommand(p, ctx) },
		{ name: 'Export REST Module', task: 'exportREST', register: (p, ctx) => registerExportRESTCommand(p, ctx) },
		{ name: 'Export Static Files', task: 'exportStaticFiles', register: (p, ctx) => registerExportStaticFilesCommand(p, ctx) },
		{ name: 'Export Current Static File', task: 'exportCurrentStaticFile', register: (p, ctx) => registerExportCurrentStaticFileCommand(p, ctx), file: providerStaticFilePath },
		{ name: 'Export Plugin Files', task: 'exportPluginFiles', register: (p, ctx) => registerExportPluginFilesCommand(p, ctx) },
		{ name: 'Export Current Plugin File', task: 'exportCurrentPluginFile', register: (p, ctx) => registerExportCurrentPluginFileCommand(p, ctx), file: providerPluginFilePath },
		{ name: 'Remove Current Static File', task: 'removeCurrentStaticFile', register: (p, ctx) => registerRemoveCurrentStaticFileCommand(p, ctx), file: providerStaticFilePath },
		{ name: 'Convert Project to dbFlow', task: 'convert2dbFlow', register: p => registerConvert2dbFLow(p, 'dbFlux.convert.to.dbFlow'), dbFlux: true },
	];

	for (const c of commandCases) {
		test(`${c.name}: run twice, registers no provider and starts ${c.task} both times`, async () => {
			const root = testWorkspaceRoot();
			const files = providerProject();
			if (c.dbFlux) {
				delete files['build.env'];
				delete files['apply.env'];
			}
			writeProjectFiles(root, files);
			await openInEditor(root, c.file ?? packageSpecPath);
			const context = c.dbFlux ? fakeContext(fixtureProjects.SINGLE.dbFluxState, dbFluxSecrets(root)) : fakeContext();
			c.register(await getProjectInfos(context), context);

			await handler!();
			await waitFor(() => runs.length === 1, 'first run started its task');
			if (c.dbFlux) {
				// the first run wrote build.env: the project is a dbFlow project now, which Convert refuses
				fs.rmSync(path.join(root, 'build.env'));
				fs.rmSync(path.join(root, 'apply.env'));
			}
			await handler!();
			await waitFor(() => runs.length === 2, 'second run started its task');

			assert.deepStrictEqual(runs, [
				{ label: `dbFlux: ${c.task}`, found: [`dbFlux: ${c.task}`] },
				{ label: `dbFlux: ${c.task}`, found: [`dbFlux: ${c.task}`] },
			]);
			assert.deepStrictEqual(capture.live().map(r => r.provider.constructor.name).sort(), providerTypes, 'still one provider per type');
			assert.deepStrictEqual(errors, []);
		});
	}

	// exportSchema, exportObject (wizards) and createDBFlow (webview) can't be driven here
	test('no file in src/provider registers a task provider, except TaskProviders.ts', () => {
		const providerDir = path.resolve(__dirname, '../../../../src/provider');
		const registering = fs.readdirSync(providerDir)
			.filter(f => f.endsWith('.ts') && fs.readFileSync(path.join(providerDir, f), 'utf8').includes('registerTaskProvider'));
		assert.deepStrictEqual(registering, ['TaskProviders.ts']);
	});
});
