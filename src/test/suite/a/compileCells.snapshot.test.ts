import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { CompileSchemasProvider } from '../../../provider/CompileSchemasProvider';
import { CompileTaskProvider, registerCompileFileCommand, registerRunSQLcli } from '../../../provider/CompileTaskProvider';
import { getProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { compileFileRequest, compileSchemasRequest } from '../../../stores/TaskRunRequest';
import { assertEnvironmentSnapshot, assertUploadSnapshot } from '../../helpers/environmentSnapshot';
import { createFakeSqlClient } from '../../helpers/fakeSqlClient';
import { clientTerminal, CommandDriver, ICommandRun } from '../../helpers/commandDriver';
import { dbFlowSqlnetSingle, fixtureProjects, levelAPlaceholders, levelAValues, packageSpecPath, projectModes } from '../../helpers/fixtureProjects';
import {
	apexInstallPath, appId, compileFileCommandTask, dbFlowSqlnetFlex, dbFlowSqlnetMulti, dbFlowSqlnetSingleFull, dbFluxSqlnetSingle,
	flexApexInstallPath, flexPackagePath, flexPluginImagePath, flexRestModulePath, flexStaticImagePath, multiPackagePath, pluginImagePath, pluginImageSource,
	reportSqlPath, restModulePath, setupFilePath,
	staticCssPath, staticCssSource, staticImagePath, staticImageSource, staticJsPath, staticJsSource,
} from '../../helpers/compileCells';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// Level A of the SQLNET cells Compile current File (every sub-path), Run trigger for current File,
// Compile selected Schemas and Run SQLcl / Run SQL+ (#43). Level B replays the snapshots
// (b/compileCells.replay.test.ts); the terminals have no script and are level A only.

// the files an upload SQL file loads: "-- now load <name>" followed by its base64 chunks
function uploadedFiles(sqlFile: string): Record<string, string> {
	const files: Record<string, string> = {};
	let current: string | undefined;
	for (const line of fs.readFileSync(sqlFile, 'utf8').split('\n')) {
		const load = line.match(/-- now load (.+)$/);
		const chunk = line.match(/dbms_lob\.append\(v_b64, '([^']*)'\);/);
		if (load) {
			current = load[1].trim();
			files[current] = '';
		} else if (chunk && current) {
			files[current] += chunk[1];
		}
	}
	return Object.fromEntries(Object.entries(files).map(([name, b64]) => [name, Buffer.from(b64, 'base64').toString('utf8')]));
}

suite('Level A: Compile current File / SQLNET, every sub-path', function () {
	// a command run waits up to 5 s for its task (waitUntil)
	this.timeout(10000);

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	teardown(async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	async function providerTask(files: Record<string, string>, file: string, context = fakeContext()) {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, files);
		await openInEditor(root, file);
		compileFileRequest.submit({ onlyTrigger: false });
		const tasks = await new CompileTaskProvider(context).provideTasks() ?? [];
		assert.strictEqual(tasks.length, 1);
		return { root, task: tasks[0] };
	}

	async function commandTask(files: Record<string, string>, file: string, context = fakeContext()) {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, files);
		await openInEditor(root, file);
		const { task, run } = await compileFileCommandTask(context);
		assert.deepStrictEqual(run.errors, []);
		return { root, task };
	}

	test('dbFlux SINGLE: the package connects as DB_APP_USER with the stored secret, without dbFlow variables', async () => {
		const root = testWorkspaceRoot();
		const project = dbFluxSqlnetSingle(root);
		const { task } = await providerTask(project.files, packageSpecPath, project.context);

		assertEnvironmentSnapshot('compileFile.SQLNET.dbFlux-single', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: 'dbFlux project, SINGLE, package spec in the app schema folder', file: packageSpecPath });
	});

	test('dbFlow MULTI: a package of the app schema connects through the proxy user', async () => {
		const { root, task } = await providerTask(dbFlowSqlnetMulti(), multiPackagePath);

		assertEnvironmentSnapshot('compileFile.SQLNET.multi', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: 'dbFlow project, MULTI, package spec in demo_multi_app', file: multiPackagePath });
	});

	test('dbFlow FLEX: the numbered schema folder connects as proxy[schema] without its number', async () => {
		const { root, task } = await providerTask(dbFlowSqlnetFlex(), flexPackagePath);

		assertEnvironmentSnapshot('compileFile.SQLNET.flex', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: 'dbFlow project, FLEX, package spec in 02_demo_flex_app', file: flexPackagePath });
	});

	test('db/_setup: runs as the admin user with the admin password', async () => {
		const { root, task } = await commandTask(dbFlowSqlnetSingleFull(), setupFilePath);

		assertEnvironmentSnapshot('compileFile.SQLNET.setup', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: 'dbFlow project, SINGLE, file in db/_setup (admin user sys)', file: setupFilePath });
	});

	test('static JavaScript: uploads the file, its minified version and source map, then moves the upload file', async () => {
		const { root, task } = await commandTask(dbFlowSqlnetSingleFull(), staticJsPath);

		const uploads = uploadedFiles(path.join(root, `${staticJsPath}.sql`));
		assert.deepStrictEqual(Object.keys(uploads), ['js/demo.js', 'js/demo.min.js', 'js/demo.js.map']);
		assert.strictEqual(uploads['js/demo.js'], staticJsSource);
		assert.strictEqual(uploads['js/demo.min.js'], 'function demoGreeting(e){return"Hello "+e}');
		assert.strictEqual(JSON.parse(uploads['js/demo.js.map']).version, 3);

		assertUploadSnapshot('compileFile.SQLNET.static-js', path.join(root, `${staticJsPath}.sql`));
		assertEnvironmentSnapshot('compileFile.SQLNET.static-js', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: `dbFlow project, SINGLE, static JavaScript of app ${appId} (Terserer)`, file: `${staticJsPath}.sql` });
	});

	test('static JavaScript without minification: uploads the file as it is', async () => {
		const config = vscode.workspace.getConfiguration('dbFlux');
		await config.update('javaScriptModification.createAndUploadJavascriptMinifiedVersion', false, vscode.ConfigurationTarget.Global);
		try {
			const { root, task } = await commandTask(dbFlowSqlnetSingleFull(), staticJsPath);

			assert.deepStrictEqual(uploadedFiles(path.join(root, `${staticJsPath}.sql`)), { 'js/demo.js': staticJsSource });
			assert.strictEqual((task.execution as vscode.ShellExecution).options?.env?.DBFLOW_FILE, `${root}/${staticJsPath}.sql`);
		} finally {
			await config.update('javaScriptModification.createAndUploadJavascriptMinifiedVersion', undefined, vscode.ConfigurationTarget.Global);
		}
	});

	test('static CSS: uploads the file and its minified version', async () => {
		const { root, task } = await commandTask(dbFlowSqlnetSingleFull(), staticCssPath);

		assert.deepStrictEqual(uploadedFiles(path.join(root, `${staticCssPath}.sql`)), {
			'css/demo.css': staticCssSource,
			'css/demo.min.css': '.demo-region{color:red;margin:0}',
		});

		assertUploadSnapshot('compileFile.SQLNET.static-css', path.join(root, `${staticCssPath}.sql`));
		assertEnvironmentSnapshot('compileFile.SQLNET.static-css', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: `dbFlow project, SINGLE, static CSS of app ${appId} (Uglifyer)`, file: `${staticCssPath}.sql` });
	});

	test('other static file: uploads it unchanged', async () => {
		const { root, task } = await commandTask(dbFlowSqlnetSingleFull(), staticImagePath);

		assert.deepStrictEqual(uploadedFiles(path.join(root, `${staticImagePath}.sql`)), { 'img/logo.svg': staticImageSource });

		assertUploadSnapshot('compileFile.SQLNET.static-file', path.join(root, `${staticImagePath}.sql`));
		assertEnvironmentSnapshot('compileFile.SQLNET.static-file', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: `dbFlow project, SINGLE, other static file of app ${appId} (SimpleUploader)`, file: `${staticImagePath}.sql` });
	});

	test('plugin file: uploads it as a plugin file', async () => {
		const { root, task } = await commandTask(dbFlowSqlnetSingleFull(), pluginImagePath);

		const sql = fs.readFileSync(path.join(root, `${pluginImagePath}.sql`), 'utf8');
		assert.deepStrictEqual(uploadedFiles(path.join(root, `${pluginImagePath}.sql`)), { 'demo_plugin.png': pluginImageSource });
		assert.match(sql, /demo_plugin/);

		assertUploadSnapshot('compileFile.SQLNET.plugin-file', path.join(root, `${pluginImagePath}.sql`));
		assertEnvironmentSnapshot('compileFile.SQLNET.plugin-file', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: `dbFlow project, SINGLE, plugin file of app ${appId} (SimpleUploader)`, file: `${pluginImagePath}.sql` });
	});

	for (const upload of [
		{ what: 'static file', name: 'static-file-flex', file: flexStaticImagePath, uploaded: { 'img/logo.svg': staticImageSource } },
		{ what: 'plugin file', name: 'plugin-file-flex', file: flexPluginImagePath, uploaded: { 'demo_plugin.png': pluginImageSource } },
	]) {
		test(`FLEX, ${upload.what}: uploads it to the application below schema and workspace`, async () => {
			const { root, task } = await commandTask(dbFlowSqlnetFlex(), upload.file);

			assert.deepStrictEqual(uploadedFiles(path.join(root, `${upload.file}.sql`)), upload.uploaded);
			assertUploadSnapshot(`compileFile.SQLNET.${upload.name}`, path.join(root, `${upload.file}.sql`));
			assertEnvironmentSnapshot(`compileFile.SQLNET.${upload.name}`, task, levelAPlaceholders(root),
				{ cell: 'Compile current File / SQLNET', description: `dbFlow project, FLEX, ${upload.what} of app ${fixtureProjects.FLEX.appId} (SimpleUploader)`, file: `${upload.file}.sql` });
		});
	}

	for (const { mode, project, install, module, suffix } of [
		{ mode: 'SINGLE', project: dbFlowSqlnetSingleFull, install: apexInstallPath, module: restModulePath, suffix: '' },
		{ mode: 'FLEX', project: dbFlowSqlnetFlex, install: flexApexInstallPath, module: flexRestModulePath, suffix: '-flex' },
	] as const) {
		const app = fixtureProjects[mode].appId;

		test(`${mode}, install.sql of an application: asks for the target application and installs into its workspace`, async () => {
			const { root, task } = await commandTask(project(), install);

			// the input box offers the ID of the folder, which the stub accepts
			assertEnvironmentSnapshot(`compileFile.SQLNET.install${suffix}`, task, levelAPlaceholders(root),
				{ cell: 'Compile current File / SQLNET', description: `dbFlow project, ${mode}, install.sql of app ${app}`, file: install });
		});

		test(`${mode}, a REST module: runs as the app schema`, async () => {
			const { root, task } = await commandTask(project(), module);

			assertEnvironmentSnapshot(`compileFile.SQLNET.rest-module${suffix}`, task, levelAPlaceholders(root),
				{ cell: 'Compile current File / SQLNET', description: `dbFlow project, ${mode}, REST module demo`, file: module });
		});
	}

	// the plugin ID and /src/ may occur anywhere in the path, the target is what follows the src folder of the app or plugin
	for (const { mode, project, base } of [
		{ mode: 'SINGLE', project: dbFlowSqlnetSingleFull, base: '' },
		{ mode: 'FLEX', project: dbFlowSqlnetFlex, base: 'plugin/src/' },
	]) {
		for (const [file, target] of [
			[`plugin/${base}f18001/PLUGIN/src/lib/PLUGIN/src/deep.txt`, 'lib/PLUGIN/src/deep.txt'],
			[`static/${base}f18001/src/lib/f18001/src/deep.txt`, 'lib/f18001/src/deep.txt'],
		]) {
			test(`${mode}, ${file}: is uploaded as ${target}`, async () => {
				const { root, task } = await commandTask({ ...project(), [file]: 'deep' }, file);

				assert.deepStrictEqual(uploadedFiles(path.join(root, `${file}.sql`)), { [target]: 'deep' });
				assert.match((task.execution as vscode.ShellExecution).options!.env!.DBFLOW_ADDITIONAL_OUTPUT, new RegExp(`_FILES#${target}$`));
			});
		}
	}

	test('reports: a SQL file named after a schema runs in that schema', async () => {
		const { root, task } = await commandTask(dbFlowSqlnetMulti(), reportSqlPath);

		assertEnvironmentSnapshot('compileFile.SQLNET.report', task, levelAPlaceholders(root),
			{ cell: 'Compile current File / SQLNET', description: 'dbFlow project, MULTI, SQL file in reports/ naming demo_multi_data', file: reportSqlPath });
	});
});

suite('Level A: Compile current File / SQLNET, a non-SQL file in reports/ (ReportTemplater)', function () {
	// the templater runs after an un-awaited CLI check (waitUntil)
	this.timeout(10000);

	const reportFile = 'reports/exports/demo.xlsx';
	const reportSource = 'XLSXDATA';
	const templateSource = 'prompt upload template\n';

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	teardown(async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	// runs Compile current File on the report file; the input box gets the new file name, the quick pick the target folder
	async function compileReport(files: Record<string, string>, pick: string | undefined, done: (root: string, run: ICommandRun) => boolean) {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, files);
		await openInEditor(root, reportFile);
		const offered: { name?: string, folders?: string[] } = {};
		const driver = new CommandDriver(fakeContext(), {
			inputBox: options => { offered.name = options?.value; return 'demo_report.sql'; },
			quickPick: items => { offered.folders = items as string[]; return pick; },
		});
		try {
			const handler = await driver.register(async ctx => registerCompileFileCommand(await getProjectInfos(ctx), ctx, 'dbFlux.compileFile'));
			await handler();
			await waitUntil(() => done(root, driver.run), () => `report not handled, active: ${vscode.window.activeTextEditor?.document.uri.fsPath}, offered: ${JSON.stringify(offered)}, errors: ${JSON.stringify(driver.run.errors)}, warnings: ${JSON.stringify(driver.run.warnings)}`);
			return { root, run: driver.run, offered };
		} finally {
			driver.dispose();
		}
	}

	// ReportTemplater ends by opening the upload SQL file: wait for that, not for the file, so no step is still running
	const opened = (target: string) => (root: string) => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(root, target);

	const withTemplate = () => ({ ...dbFlowSqlnetMulti(), [reportFile]: reportSource, 'reports/exports/template.sql': templateSource });

	test('writes an upload SQL file with the template into the picked schema folder and starts no task', async () => {
		const target = 'db/demo_multi_data/tables/demo_report.sql';
		const { root, run, offered } = await compileReport(withTemplate(), 'db/demo_multi_data/tables', opened(target));

		assert.deepStrictEqual(run.errors, []);
		assert.deepStrictEqual(run.tasks, []);
		assert.match(offered.name!, /^demo\.xlsx_\d{4}-\d{2}-\d{2}\.sql$/);
		assert.ok(offered.folders!.includes('db/demo_multi_data/tables'), JSON.stringify(offered.folders));
		const sql = fs.readFileSync(path.join(root, target), 'utf8');
		assert.match(sql, /l_file_name +varchar2\(2000\) := 'demo\.xlsx';/);
		assert.ok(sql.includes(`dbms_lob.append(l_b64, '${Buffer.from(reportSource).toString('base64')}');`), sql);
		assert.ok(sql.includes(templateSource), sql);
		assert.ok(!fs.existsSync(path.join(root, 'reports/exports/demo_report.sql')), 'moved out of reports/');
		assert.strictEqual(fs.readFileSync(path.join(root, reportFile), 'utf8'), reportSource, 'the report file stays');
	});

	test('no folder picked: the upload SQL file stays next to the report file', async () => {
		const target = 'reports/exports/demo_report.sql';
		const { run } = await compileReport(withTemplate(), undefined, opened(target));

		assert.deepStrictEqual(run.errors, []);
		assert.deepStrictEqual(run.tasks, []);
	});

	test('reports it when the upload SQL file cannot be opened', async () => {
		const window = vscode.window as any;
		const showTextDocument = window.showTextDocument;
		window.showTextDocument = async (document: vscode.Uri, ...args: unknown[]) => {
			if (document.fsPath.endsWith('demo_report.sql')) {
				throw new Error('cannot open demo_report.sql');
			}
			return showTextDocument.call(window, document, ...args);
		};
		try {
			const { run } = await compileReport(withTemplate(), undefined, (_root, r) => r.errors.length >= 1);
			assert.deepStrictEqual(run.errors, ['dbFlux: cannot open demo_report.sql']);
		} finally {
			window.showTextDocument = showTextDocument;
		}
	});

	test('without template.sql: reports the missing template once, writes nothing and starts no task', async () => {
		const { root, run } = await compileReport({ ...dbFlowSqlnetMulti(), [reportFile]: reportSource }, undefined, (_root, r) => r.errors.length >= 1);

		assert.deepStrictEqual(run.errors, [`dbFlux: No template found in folder ${path.join(root, 'reports/exports')}`]);
		assert.deepStrictEqual(run.tasks, []);
		assert.deepStrictEqual(fs.readdirSync(path.join(root, 'reports/exports')).sort(), ['demo.xlsx', 'demo_multi_data_export.sql']);
	});

	test('without db/: offers no schema folder and leaves the upload SQL file next to the report file', async () => {
		const target = 'reports/exports/demo_report.sql';
		const files = Object.fromEntries(Object.entries(withTemplate()).filter(([file]) => !file.startsWith('db/')));
		const { root, run, offered } = await compileReport(files, undefined, opened(target));

		assert.ok(!fs.existsSync(path.join(root, 'db')), 'the project has no db/ folder');
		assert.deepStrictEqual(run.errors, []);
		assert.deepStrictEqual(offered.folders, []);
		assert.deepStrictEqual(run.tasks, []);
	});
});

suite('Level A: Compile current File / SQLNET, no SQL client on PATH', function () {
	this.timeout(10000);

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	teardown(async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	test('reports the missing client and starts no task', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowSqlnetSingle());
		await openInEditor(root, packageSpecPath);
		const driver = new CommandDriver(fakeContext(), { clisOnPath: [] });
		try {
			const handler = await driver.register(async ctx => registerCompileFileCommand(await getProjectInfos(ctx), ctx, 'dbFlux.compileFile'));
			await handler();
			await waitUntil(() => driver.run.errors.length >= 1, () => 'no error reported');

			assert.deepStrictEqual(driver.run.errors, ['dbFlux: No executable sqlplus found on path!']);
			assert.deepStrictEqual(driver.run.tasks, []);
		} finally {
			driver.dispose();
		}
	});
});

suite('Level A: Run trigger for current File / SQLNET', function () {
	// a command run waits up to 5 s for its task (waitUntil)
	this.timeout(10000);

	const config = () => vscode.workspace.getConfiguration('dbFlux');
	const triggerFolders = projectModes.map(mode => fixtureProjects[mode].appSchemaFolder);

	setup(async () => {
		clearTestWorkspace();
		resetCompileTaskStore();
		// one trigger run and one trigger call per app schema folder of the fixture projects: a file matches only its own
		await config().update('customTriggerRuns', triggerFolders.map(folder =>
			({ triggeringExpression: `db/${folder}/sources/packages/.*\\.pks`, runFile: `db/${folder}/scripts/after_compile.sql`, runFileParameters: ['first value', 'second'] }),
		), vscode.ConfigurationTarget.Global);
		await config().update('customTriggerCalls', triggerFolders.map(folder =>
			({ triggeringExpression: `db/${folder}/sources/packages/.*\\.pks`, runMethod: 'demo_pkg.get_script', runMethodTargetFile: `db/${folder}/scripts/generated.sql` }),
		), vscode.ConfigurationTarget.Global);
	});

	teardown(async () => {
		await config().update('customTriggerRuns', undefined, vscode.ConfigurationTarget.Global);
		await config().update('customTriggerCalls', undefined, vscode.ConfigurationTarget.Global);
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	test('runs only the matching custom trigger runs and calls, each with a quoted connect string', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowSqlnetSingle());
		await openInEditor(root, packageSpecPath);
		const { task, run } = await compileFileCommandTask(fakeContext(), 'dbFlux.runTriggerForCurrentFile');
		assert.deepStrictEqual(run.errors, []);

		const env = (task.execution as vscode.ShellExecution).options?.env ?? {};
		assert.strictEqual(env.DBFLOW_TRIGGER_ONLY, 'YES');
		assert.strictEqual(env.DBFLOW_CONN_RUNS, `demo/"${levelAValues.appPwd}"@${levelAValues.tns}`);

		assertEnvironmentSnapshot('runTrigger.SQLNET', task, levelAPlaceholders(root),
			{ cell: 'Run trigger for current File / SQLNET', description: 'dbFlow project, SINGLE, one custom trigger run and one custom trigger call', file: packageSpecPath });
	});

	test('the runs and calls use the app password entered in this session when none is stored', async () => {
		const root = testWorkspaceRoot();
		const files = dbFlowSqlnetSingle();
		writeProjectFiles(root, { ...files, 'apply.env': files['apply.env'].replace(/^DB_APP_PWD=.*$/m, 'DB_APP_PWD=') });
		await openInEditor(root, packageSpecPath);
		CompileTaskStore.getInstance().appPwd = 'typed';
		const { task, run } = await compileFileCommandTask(fakeContext(), 'dbFlux.runTriggerForCurrentFile');
		assert.deepStrictEqual(run.errors, []);

		const env = (task.execution as vscode.ShellExecution).options?.env ?? {};
		assert.strictEqual(env.DBFLOW_CONN_RUNS, `demo/"typed"@${levelAValues.tns}`);
		assert.strictEqual(env.DBFLOW_CONN_CALLS, `demo/"typed"@${levelAValues.tns}`);
	});

	const modeCases = [
		{ mode: 'MULTI', files: dbFlowSqlnetMulti, file: multiPackagePath, snapshot: 'runTrigger.SQLNET.multi' },
		{ mode: 'FLEX', files: dbFlowSqlnetFlex, file: flexPackagePath, snapshot: 'runTrigger.SQLNET.flex' },
	] as const;

	for (const c of modeCases) {
		test(`${c.mode}: the trigger runs and calls of the app schema connect as ${fixtureProjects[c.mode].connectionUser}`, async () => {
			const root = testWorkspaceRoot();
			writeProjectFiles(root, c.files());
			await openInEditor(root, c.file);
			const { task, run } = await compileFileCommandTask(fakeContext(), 'dbFlux.runTriggerForCurrentFile');
			assert.deepStrictEqual(run.errors, []);

			const env = (task.execution as vscode.ShellExecution).options?.env ?? {};
			assert.strictEqual(env.DBFLOW_CONN_RUNS, `${fixtureProjects[c.mode].connectionUser}/"${levelAValues.appPwd}"@${levelAValues.tns}`);

			assertEnvironmentSnapshot(c.snapshot, task, levelAPlaceholders(root),
				{ cell: 'Run trigger for current File / SQLNET', description: `dbFlow project, ${c.mode}, one custom trigger run and one custom trigger call of ${fixtureProjects[c.mode].appSchemaFolder}`, file: c.file });
		});
	}
});

suite('Level A: Compile selected Schemas / SQLNET', () => {
	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	teardown(async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	async function schemasTask(files: Record<string, string>, schemas: string[]) {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, files);
		CompileTaskStore.getInstance().selectedSchemas = schemas;
		compileSchemasRequest.submit({ compileOption: 'Invalid' });
		const tasks = await new CompileSchemasProvider(fakeContext()).provideTasks() ?? [];
		assert.strictEqual(tasks.length, 1);
		return { root, task: tasks[0] };
	}

	test('SINGLE: one connection as DB_APP_USER', async () => {
		const { root, task } = await schemasTask(dbFlowSqlnetSingle(), ['db/demo']);

		assertEnvironmentSnapshot('compileSchemas.SQLNET', task, levelAPlaceholders(root),
			{ cell: 'Compile selected Schemas / SQLNET', description: 'dbFlow project, SINGLE, schema demo, invalid objects only' });
	});

	test('MULTI: one proxy connection per selected schema, the passwords in the same order', async () => {
		const { root, task } = await schemasTask(dbFlowSqlnetMulti(), ['db/demo_multi_data', 'db/demo_multi_logic', 'db/demo_multi_app']);

		assert.deepStrictEqual((task.execution as vscode.ShellExecution).args,
			['"demo_multi_depl[demo_multi_data]"', '"demo_multi_depl[demo_multi_logic]"', '"demo_multi_depl[demo_multi_app]"']);
		assertEnvironmentSnapshot('compileSchemas.SQLNET.multi', task, levelAPlaceholders(root),
			{ cell: 'Compile selected Schemas / SQLNET', description: 'dbFlow project, MULTI, all three schemas, invalid objects only' });
	});

	test('FLEX: the numbered schema folders connect through the proxy user without their number', async () => {
		const { root, task } = await schemasTask(dbFlowSqlnetFlex(), ['db/01_demo_flex_data', 'db/02_demo_flex_app']);

		assert.deepStrictEqual((task.execution as vscode.ShellExecution).args,
			['"demo_flex_depl[demo_flex_data]"', '"demo_flex_depl[demo_flex_app]"']);
		assertEnvironmentSnapshot('compileSchemas.SQLNET.flex', task, levelAPlaceholders(root),
			{ cell: 'Compile selected Schemas / SQLNET', description: 'dbFlow project, FLEX, 01_demo_flex_data and 02_demo_flex_app, invalid objects only' });
	});
});

suite('Level A: Run SQLcl / Run SQL+ terminals', function () {
	// a command run waits up to 5 s for its task (waitUntil)
	this.timeout(10000);

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	teardown(async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	async function openTerminal(files: Record<string, string>, command: string, cli: string, pick?: string) {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, files);
		const driver = new CommandDriver(fakeContext(), {
			quickPick: items => pick ? (items as vscode.QuickPickItem[]).find(item => item.label === pick) : (items as vscode.QuickPickItem[])[0],
		});
		try {
			const handler = await driver.register(async ctx => registerRunSQLcli(await getProjectInfos(ctx), command, cli, ctx));
			await handler();
			return driver.run;
		} finally {
			driver.dispose();
		}
	}

	const cases = [
		{ name: 'Run SQLcl, SINGLE', command: 'dbFlux.runSQLcli', cli: 'sql', files: dbFlowSqlnetSingle, pick: undefined, user: 'demo' },
		{ name: 'Run SQL+, SINGLE', command: 'dbFlux.runSQLplus', cli: 'sqlplus', files: dbFlowSqlnetSingle, pick: undefined, user: 'demo' },
		{ name: 'Run SQLcl, MULTI, logic schema picked', command: 'dbFlux.runSQLcli', cli: 'sql', files: dbFlowSqlnetMulti, pick: 'demo_multi_logic', user: 'demo_multi_depl[demo_multi_logic]' },
		{ name: 'Run SQL+, FLEX, numbered data folder picked', command: 'dbFlux.runSQLplus', cli: 'sqlplus', files: dbFlowSqlnetFlex, pick: '01_demo_flex_data', user: 'demo_flex_depl[demo_flex_data]' },
	];

	for (const c of cases) {
		test(`${c.name}: the connect string is in the environment of the terminal, not in its arguments`, async () => {
			const run = await openTerminal(c.files(), c.command, c.cli, c.pick);

			assert.deepStrictEqual(run.errors, []);
			assert.deepStrictEqual(run.terminals, [clientTerminal(c.cli, `${c.user}/"${levelAValues.appPwd}"@${levelAValues.tns}`)]);
		});
	}

	test('a password with a space reaches the client as one argument', async () => {
		const files = dbFlowSqlnetSingle();
		files['apply.env'] = files['apply.env'].replace(`DB_APP_PWD=${levelAValues.appPwd}`, 'DB_APP_PWD="abc defg"');
		const run = await openTerminal(files, 'dbFlux.runSQLcli', 'sql');

		// what the terminal runs, without the login profile (-l)
		const { shellArgs, env } = run.terminals[0];
		const [, script] = shellArgs as string[];
		const sqlcli = createFakeSqlClient();
		try {
			execFileSync('bash', ['-c', script], { env: { ...process.env, ...sqlcli.env('success'), ...env } as NodeJS.ProcessEnv });
			assert.deepStrictEqual(sqlcli.calls().map(call => [call.name, call.argv]), [['sql', [`demo/"abc defg"@${levelAValues.tns}`]]]);
		} finally {
			sqlcli.dispose();
		}
	});
});
