import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { getProjectInfos, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { CompileSchemasProvider } from '../../../provider/CompileSchemasProvider';
import { CompileTaskProvider, registerCompileFileCommand, registerCompileSchemasCommand } from '../../../provider/CompileTaskProvider';
import { ExportDBObjectProvider, ExportDBSchemaProvider, registerExportDBObjectCommand, registerExportDBSchemaCommand } from '../../../provider/ExportDBSchemaProvider';
import { ExportCurrentPluginFileProvider, ExportPluingFilesProvider, registerExportCurrentPluginFileCommand, registerExportPluginFilesCommand } from '../../../provider/ExportPluginFilesProvider';
import { ExportCurrentStaticFileProvider, ExportStaticFilesProvider, registerExportCurrentStaticFileCommand, registerExportStaticFilesCommand } from '../../../provider/ExportStaticFilesProvider';
import { ExportTaskPluginProvider, ExportTaskProvider, registerExportAPEXCommand, registerExportAPEXPluginCommand } from '../../../provider/ExportTaskProvider';
import { RemoveStaticFileProvider, registerRemoveCurrentStaticFileCommand } from '../../../provider/RemoveStaticFileProvider';
import { registerExportRESTCommand, RestTaskProvider } from '../../../provider/RestTaskProvider';
import * as runRequests from '../../../stores/TaskRunRequest';
import { CommandDriver, ICommandStubs } from '../../helpers/commandDriver';
import { reportSqlPath, reportSqlSource, setupFilePath, setupSource, staticCssPath, staticCssSource, staticImagePath, staticImageSource, staticJsPath, staticJsSource, pluginImagePath, pluginImageSource } from '../../helpers/compileCells';
import { withEnvironment } from '../../helpers/environment';
import { exportProjects } from '../../helpers/exportProjects';
import { IFakeRestCompile, IFakeRestCompileOptions, startFakeRestCompile } from '../../helpers/fakeRestCompile';
import { dbFlowRest, levelAValues, packageSpecPath } from '../../helpers/fixtureProjects';
import { stubQuickInputs } from '../../helpers/quickInputs';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// Level A of the check before the first REST call (#30): every command that starts a REST task asks
// GET compile first and starts nothing when the server, the credentials or the settings don't allow it.

type RunRequestName = keyof typeof runRequests;

interface IRestCommand {
	name: string;
	request: RunRequestName;
	script: string;
	register: (p: IProjectInfos, context: vscode.ExtensionContext) => vscode.Disposable;
	provider: (context: vscode.ExtensionContext) => vscode.TaskProvider;
	file?: string;    // the open file
}

const project = exportProjects.SINGLE;
const pluginJsPath = project.pluginFile;
const pluginCssPath = `${project.pluginFolder}/src/css/demo_plugin.css`;
const restModuleFile = `${project.restModule}/demo.module.sql`;
const apexInstall = `${project.apexFolder}/install.sql`;

const compileFile = (name: string, file: string): IRestCommand => ({
	name: `Compile current File, ${name}`, request: 'compileFileRequest', script: 'rest_compile.sh', file,
	register: (p, c) => registerCompileFileCommand(p, c), provider: c => new CompileTaskProvider(c),
});

const restCommands: IRestCommand[] = [
	compileFile('package', packageSpecPath),
	compileFile('REST module', restModuleFile),
	compileFile('APEX application', apexInstall),
	compileFile('static JavaScript', staticJsPath),
	compileFile('static CSS', staticCssPath),
	compileFile('other static file', staticImagePath),
	compileFile('plugin JavaScript', pluginJsPath),
	compileFile('plugin CSS', pluginCssPath),
	compileFile('other plugin file', pluginImagePath),
	compileFile('SQL file in reports/', reportSqlPath),
	compileFile('SQL file elsewhere', 'scripts/any.sql'),
	{ name: 'Compile selected Schemas', request: 'compileSchemasRequest', script: 'rest_compile_schema.sh',
		register: (p, c) => registerCompileSchemasCommand(p, c), provider: c => new CompileSchemasProvider(c) },
	{ name: 'Export APEX Application', request: 'exportAPEXRequest', script: 'rest_export_app.sh',
		register: (p, c) => registerExportAPEXCommand(p, c), provider: c => new ExportTaskProvider(c) },
	{ name: 'Export APEX Plugin', request: 'exportAPEXPluginRequest', script: 'rest_export_plug.sh',
		register: (p, c) => registerExportAPEXPluginCommand(p, c), provider: c => new ExportTaskPluginProvider(c) },
	{ name: 'Export REST Module', request: 'exportRESTRequest', script: 'rest_export_rest.sh',
		register: (p, c) => registerExportRESTCommand(p, c), provider: c => new RestTaskProvider(c) },
	{ name: 'Export DB Schema', request: 'exportSchemaRequest', script: 'rest_export_schema.sh',
		register: (p, c) => registerExportDBSchemaCommand(p, c), provider: c => new ExportDBSchemaProvider(c) },
	{ name: 'Export DB Object', request: 'exportObjectRequest', script: 'rest_export_schema.sh', file: packageSpecPath,
		register: (p, c) => registerExportDBObjectCommand(p, c), provider: c => new ExportDBObjectProvider(c) },
	{ name: 'Export Static Files', request: 'exportStaticFilesRequest', script: 'rest_export_static_files.sh',
		register: (p, c) => registerExportStaticFilesCommand(p, c), provider: c => new ExportStaticFilesProvider(c) },
	{ name: 'Export current Static File', request: 'exportCurrentStaticFileRequest', script: 'rest_export_static_files.sh', file: staticJsPath,
		register: (p, c) => registerExportCurrentStaticFileCommand(p, c), provider: c => new ExportCurrentStaticFileProvider(c) },
	{ name: 'Export Plugin Files', request: 'exportPluginFilesRequest', script: 'rest_export_plugin_files.sh',
		register: (p, c) => registerExportPluginFilesCommand(p, c), provider: c => new ExportPluingFilesProvider(c) },
	{ name: 'Export current Plugin File', request: 'exportCurrentPluginFileRequest', script: 'rest_export_plugin_files.sh', file: pluginJsPath,
		register: (p, c) => registerExportCurrentPluginFileCommand(p, c), provider: c => new ExportCurrentPluginFileProvider(c) },
	{ name: 'Remove current Static File', request: 'removeStaticFileRequest', script: 'rest_remove_static_file.sh', file: staticJsPath,
		register: (p, c) => registerRemoveCurrentStaticFileCommand(p, c), provider: c => new RemoveStaticFileProvider(c) },
];

// run requests that never start a REST task: refused in REST mode (restModeGuard.test.ts), or no database at all
const withoutRest: RunRequestName[] = ['testRequest', 'convertToDBFlowRequest', 'createDBFlowRequest'];

const projectFiles = {
	...project.files,
	[staticJsPath]: staticJsSource, [staticCssPath]: staticCssSource, [staticImagePath]: staticImageSource,
	[pluginCssPath]: staticCssSource, [pluginImagePath]: pluginImageSource,
	[reportSqlPath]: reportSqlSource, 'scripts/any.sql': reportSqlSource, [setupFilePath]: setupSource,
};

suite('Level A: the check before every REST command (#30)', function () {
	this.timeout(15000);

	let environment: ReturnType<typeof withEnvironment>;
	let quickInputs: ReturnType<typeof stubQuickInputs>;
	let server: IFakeRestCompile | undefined;

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		environment = withEnvironment({ REST_CLIENT_TOKEN: undefined, REST_OAUTH_BASIC_B64: undefined, REST_ALLOW_HTTP: undefined });
		quickInputs = stubQuickInputs();
	});

	teardown(async () => {
		quickInputs.dispose();
		environment.dispose();
		await server?.close();
		server = undefined;
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	// the REST fixture project against the fake server; applyLines: further apply.env lines, the last assignment wins
	async function prepare(options: IFakeRestCompileOptions, applyLines: string[] = []): Promise<string> {
		server = await startFakeRestCompile({ clientToken: levelAValues.restClientToken, basicB64: levelAValues.restBasicB64, ...options });
		const files = dbFlowRest();
		writeProjectFiles(testWorkspaceRoot(), { ...projectFiles, ...files, 'build.env': `${files['build.env']}WORKSPACE=DEMO\n`, 'apply.env': files['apply.env'] + [
			`REST_SQL_URL=${server.sqlUrl}`, `REST_OAUTH_TOKEN_URL=${server.tokenUrl}`, 'REST_ALLOW_HTTP=TRUE', ...applyLines, '',
		].join('\n') });
		return testWorkspaceRoot();
	}

	async function runCommand(command: IRestCommand, stubs: ICommandStubs = {}, done?: (run: CommandDriver['run']) => boolean) {
		if (command.file) {
			await openInEditor(testWorkspaceRoot(), command.file);
		}
		const driver = new CommandDriver(fakeContext(), { taskProvider: command.provider, skipCommands: ['dbFlux.showRESTCompileGuide'], ...stubs });
		try {
			const handler = await driver.register(async c => command.register(await getProjectInfos(c), c));
			await handler();
			await waitUntil(() => done ? done(driver.run) : driver.run.tasks.length + driver.run.errors.length > 0,
				() => `neither a task nor an error, warnings: ${JSON.stringify(driver.run.warnings)}`);
			return driver.run;
		} finally {
			driver.dispose();
		}
	}

	const routes = () => server!.requests.map(r => r.route);
	const scriptOf = (task: vscode.Task) => path.basename(String((task.execution as vscode.ShellExecution).commandLine ?? (task.execution as vscode.ShellExecution).command));

	test('the table covers every run request and every REST script', () => {
		const requests = Object.entries(runRequests).filter(([, value]) => value instanceof runRequests.TaskRunRequest).map(([name]) => name);
		assert.deepStrictEqual([...new Set(restCommands.map(c => c.request)), ...withoutRest].sort(), requests.sort());

		const scripts = fs.readdirSync(path.resolve(__dirname, '../../../../dist/shell')).filter(name => /^rest_.*\.sh$/.test(name));
		assert.deepStrictEqual([...new Set(restCommands.map(c => c.script))].sort(), scripts.sort());
	});

	for (const command of restCommands) {
		suite(command.name, () => {
			test('api_level 3: refused with the upgrade message, the button opens the install guide', async () => {
				await prepare({ apiLevel: 3, version: '1.3.0' });
				const buttons: string[] = [];
				const run = await runCommand(command, { messageAnswer: (_message, items) => { buttons.push(...items); return items[0]; } }, r => r.commands.length > 0);

				assert.deepStrictEqual(run.tasks, []);
				assert.strictEqual(run.errors.length, 1, JSON.stringify(run.errors));
				assert.match(run.errors[0], /^dbFlux: .* api_level 3 .*needs api_level 4 or higher/);
				assert.deepStrictEqual(buttons, ['Show Install Guide']);
				assert.deepStrictEqual(run.commands, ['dbFlux.showRESTCompileGuide']);
				assert.deepStrictEqual(routes(), ['POST token', 'GET compile']);
			});

			test('api_level 5: runs the REST script', async () => {
				await prepare({ apiLevel: 5 });
				const run = await runCommand(command);

				assert.deepStrictEqual(run.errors, []);
				assert.deepStrictEqual(run.tasks.map(scriptOf), [command.script]);
				assert.deepStrictEqual(routes(), ['POST token', 'GET compile']);
			});

			test('without REST_CLIENT_TOKEN: stops before any request', async () => {
				await prepare({}, ['REST_CLIENT_TOKEN=']);
				const run = await runCommand(command);

				assert.deepStrictEqual(run.tasks, []);
				assert.match(run.errors.join('\n'), /set REST_CLIENT_TOKEN/);
				assert.deepStrictEqual(routes(), []);
			});
		});
	}

	const compile = restCommands[0];

	test('401: the credentials error, without the install guide', async () => {
		await prepare({ clientToken: 'another-token' });
		const buttons: string[] = [];
		const run = await runCommand(compile, { messageAnswer: (_message, items) => { buttons.push(...items); return undefined; } });

		assert.deepStrictEqual(run.tasks, []);
		assert.match(run.errors[0], /rejected the credentials \(HTTP 401\)/);
		assert.ok(!run.errors[0].includes(levelAValues.restClientToken));
		assert.deepStrictEqual(buttons, []);
	});

	test('http:// without REST_ALLOW_HTTP: stops before any request', async () => {
		await prepare({}, ['REST_ALLOW_HTTP=']);
		const run = await runCommand(compile);
		assert.deepStrictEqual(run.tasks, []);
		assert.match(run.errors[0], /REST_ALLOW_HTTP=TRUE/);
		assert.deepStrictEqual(routes(), []);
	});

	test('token-only: no API key prompt, no token request', async () => {
		await prepare({ oauth: false }, ['REST_USES_OAUTH=FALSE', 'REST_OAUTH_TOKEN_URL=', 'REST_OAUTH_BASIC_B64=']);
		const run = await runCommand(compile, { inputBox: options => assert.fail(`prompt: ${options?.prompt}`) });
		assert.deepStrictEqual(run.errors, []);
		assert.strictEqual(run.tasks.length, 1);
		assert.deepStrictEqual(routes(), ['GET compile']);
	});

	// Export APEX Application asked the server before the API key was known
	test('without a stored API key the user is asked for it before the check, once', async () => {
		await prepare({}, ['REST_OAUTH_BASIC_B64=']);
		let prompts = 0;
		const run = await runCommand(restCommands.find(c => c.request === 'exportAPEXRequest')!, { inputBox: () => { prompts++; return levelAValues.restBasicB64; } });
		assert.deepStrictEqual(run.errors, []);
		assert.strictEqual(run.tasks.length, 1);
		assert.strictEqual(prompts, 1);
	});

	test('a setting changed in apply.env counts at the next run, without a reload', async () => {
		await prepare({}, ['REST_CLIENT_TOKEN=']);
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		const driver = new CommandDriver(fakeContext());
		try {
			const handler = await driver.register(async c => compile.register(await getProjectInfos(c), c));
			await handler();
			await waitUntil(() => driver.run.errors.length === 1, () => 'not refused');
			fs.appendFileSync(path.join(testWorkspaceRoot(), 'apply.env'), `REST_CLIENT_TOKEN=${levelAValues.restClientToken}\n`);
			await handler();
			await driver.waitForTasks();
			assert.strictEqual(driver.run.errors.length, 1);
		} finally {
			driver.dispose();
		}
	});

	test('refused: no minified or upload file is generated', async () => {
		const root = await prepare({ apiLevel: 3 });
		await runCommand(restCommands.find(c => c.file === staticJsPath)!);
		assert.deepStrictEqual(fs.readdirSync(path.join(root, path.dirname(staticJsPath))), [path.basename(staticJsPath)]);
	});

	test('a file dbFlux does not compile makes no request', async () => {
		await prepare({ apiLevel: 3 });
		writeProjectFiles(testWorkspaceRoot(), { 'docs/readme.txt': 'text\n' });
		const run = await runCommand(compileFile('text file', 'docs/readme.txt'), {}, r => r.warnings.length > 0);
		assert.deepStrictEqual([run.errors, run.tasks], [[], []]);
		assert.deepStrictEqual(routes(), []);
	});

	test('SQLNET projects are not asked for REST settings', async () => {
		await prepare({}, ['CONN_MODE=SQLNET', 'DB_APP_USER=demo', 'DB_APP_PWD=pwd', 'DB_TNS=localhost:1521/none', 'REST_CLIENT_TOKEN=']);
		const run = await runCommand(compile);
		assert.deepStrictEqual(run.errors, []);
		assert.deepStrictEqual(run.tasks.map(scriptOf), ['deploy.sh']);
		assert.deepStrictEqual(routes(), []);
	});
});
