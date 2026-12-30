import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { IEnvironmentSnapshot, IScriptResult, loadEnvironmentSnapshot, runSnapshotScript } from '../../helpers/environmentSnapshot';
import { exportModes, exportProjects, IExportProject, pluginFileName, pluginName, staticFileSource } from '../../helpers/exportProjects';
import { createFakeSqlClient, IFakeSqlClient, ISqlClientCall, SqlClientScenario } from '../../helpers/fakeSqlClient';
import { levelBClients, levelBPlaceholders, levelBValues, packageSpecSource } from '../../helpers/fixtureProjects';
import { createScriptProject } from '../../helpers/testProject';
import { storedZip } from '../../helpers/zip';

// Level B: the export scripts run with the environment snapshots of level A (a/exports.snapshot.test.ts),
// against the fake SQL client, once per project mode and per client (DBFLOW_SQLCLI, like level C does).
// The password has a space: it must arrive as exactly one logon argument user/"abc defg"@tns.

const { tns, appPwd: password } = levelBValues;
const clients = levelBClients;

// the export ZIP as base64 in lines of 64, like SQL*Plus prints a clob: what the export blocks return
function base64Zip(entries: Record<string, string>): string {
	return (storedZip(entries).toString('base64').match(/.{1,64}/g) ?? []).join('\n') + '\n';
}

interface IRun {
	project: string;
	sqlcli: IFakeSqlClient;
	snapshot: IEnvironmentSnapshot;
	p: IExportProject;
	// runs the script; client: DBFLOW_SQLCLI, output: files the fake prints per call (1-based)
	run(options?: { client?: string, dbFolder?: string, scenario?: SqlClientScenario, outputs?: Record<number, string> }): Promise<IScriptResult>;
	calls(): ISqlClientCall[];
	logon: string;
}

// one suite per export cell and project mode: a fresh project (the files of the mode) and fake client per test
function exportSuite(cell: string, title: string, body: (ctx: () => IRun) => void) {
	for (const mode of exportModes) {
		suite(`Level B: ${title} / SQLNET / ${mode} (fake SQL client)`, () => {
			const p = exportProjects[mode];
			let ctx: IRun;

			setup(() => {
				const snapshot = loadEnvironmentSnapshot(`${cell}.SQLNET.${mode}`);
				const project = createScriptProject(p.files);
				const sqlcli = createFakeSqlClient();
				const outputDir = fs.mkdtempSync(path.join(sqlcli.logDir, '..', 'out-'));
				ctx = {
					project, sqlcli, snapshot, p,
					logon: `${p.connectionUser}/"${password}"@${tns}`,
					calls: () => sqlcli.calls(),
					run: (options = {}) => {
						const env = sqlcli.env(options.scenario ?? 'success');
						if (options.client) {
							env.DBFLOW_SQLCLI = options.client;
						}
						if (options.dbFolder) {
							env.DBFLOW_DB_FOLDER = options.dbFolder;
						}
						for (const [n, content] of Object.entries(options.outputs ?? {})) {
							const file = path.join(outputDir, `${n}.out`);
							fs.writeFileSync(file, content);
							env[`FAKE_SQLCLI_OUTPUT_${n}`] = file;
						}
						return runSnapshotScript(snapshot,
							levelBPlaceholders(project, { APP_ID: p.appId }),
							{ cwd: project, env });
					},
				};
			});

			teardown(() => {
				ctx.sqlcli.dispose();
				fs.rmSync(ctx.project, { recursive: true, force: true });
			});

			body(() => ctx);
		});
	}
}

const out = (r: IScriptResult) => r.stdout + r.stderr;

exportSuite('exportAPEX', 'Export APEX Application (export_app.sh)', ctx => {
	test('connects once with SQLcl and one quoted logon argument and exports the application split', async () => {
		const { p, project, run, calls, logon } = ctx();
		// no earlier export: the fake client writes no new one, which would count as a failed export
		fs.rmSync(path.join(project, p.apexFolder), { recursive: true });
		const result = await run();

		assert.strictEqual(result.code, 0, out(result));
		const c = calls();
		assert.strictEqual(c.length, 1, out(result));
		// apex export is a SQLcl command: export_app.sh always runs "sql"
		assert.strictEqual(c[0].name, 'sql');
		assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
		assert.match(c[0].stdin, new RegExp(`apex export -applicationid ${p.appId} -split`));
		// apex export -split writes f<APP_ID> into the folder of the app
		assert.strictEqual(c[0].cwd, path.join(project, path.dirname(p.apexFolder)));
		assert.match(result.plain, new RegExp(`done exporting Application ${p.appId}`));
		assert.doesNotMatch(result.stderr, /No such file or directory/);
	});

	test('fails and keeps the previous export when the client fails', async () => {
		const { p, project, run } = ctx();
		const result = await run({ scenario: 'ora' });

		assert.notStrictEqual(result.code, 0, out(result));
		assert.match(result.plain, /ORA-00942/);
		assert.match(result.plain, new RegExp(`failure during export of Application ${p.appId}`));
		assert.ok(fs.existsSync(path.join(project, p.apexFolder, 'install.sql')), 'previous export restored');
	});
});

exportSuite('exportAPEXPlugin', 'Export APEX Plugin (export_plug.sh)', ctx => {
	test('asks for the plugin id, then exports the plugin component with SQLcl', async () => {
		const { p, project, run, calls, logon } = ctx();
		// no earlier export: the fake client writes no new one, which would count as a failed export
		fs.rmSync(path.join(project, p.pluginFolder, `${pluginFileName}.sql`));
		const result = await run({ outputs: { 1: '4711\n' } });

		assert.strictEqual(result.code, 0, out(result));
		const c = calls();
		assert.strictEqual(c.length, 2, out(result));
		assert.deepStrictEqual(c.map(call => call.name), ['sql', 'sql']);
		assert.deepStrictEqual(c[0].argv, ['-S', '-L', logon]);
		assert.match(c[0].stdin, new RegExp(`application_id = ''${p.appId}'' and name = upper\\(''${pluginName}''\\)`));
		assert.deepStrictEqual(c[1].argv, ['-s', '-l', logon]);
		assert.match(c[1].stdin, new RegExp(`apex export -applicationid ${p.appId} -expcomponents PLUGIN:4711`));
		assert.match(result.plain, /done exporting Plugin/);
		// the export runs inside the plugin folder, where f<APP_ID>.sql becomes <plugin>.sql
		assert.strictEqual(c[1].cwd, path.join(project, p.pluginFolder));
		assert.doesNotMatch(result.stderr, /No such file or directory/);
	});

	test('fails and keeps the previous plugin export when the client fails', async () => {
		const { p, project, run } = ctx();
		const result = await run({ scenario: 'ora' });

		assert.notStrictEqual(result.code, 0, out(result));
		assert.match(result.plain, /failure during export of Plugin/);
		assert.ok(fs.existsSync(path.join(project, p.pluginFolder, `${pluginFileName}.sql`)), 'previous export restored');
	});
});

exportSuite('exportREST', 'Export REST Module (export_rest.sh)', ctx => {
	test('exports the module with SQLcl into <module>/<module>.module.sql', async () => {
		const { p, project, sqlcli, run, calls, logon } = ctx();
		const result = await run();

		assert.strictEqual(result.code, 0, out(result));
		const c = calls();
		assert.strictEqual(c.length, 1, out(result));
		assert.strictEqual(c[0].name, 'sql');
		assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
		assert.match(c[0].stdin, /rest export demo/);
		assert.strictEqual(fs.readFileSync(path.join(project, p.restModule, 'demo.module.sql'), 'utf8'), sqlcli.cannedOutput('success'));
		assert.match(result.plain, /done exporting REST Module demo/);
	});

	test('fails, shows the error and keeps the previous module export when the client fails', async () => {
		const { p, project, run } = ctx();
		const result = await run({ scenario: 'ora' });

		assert.notStrictEqual(result.code, 0, out(result));
		assert.match(result.plain, /ORA-00942/);
		assert.match(result.plain, /failure during export of REST Module demo/);
		assert.strictEqual(fs.readFileSync(path.join(project, p.restModule, 'demo.module.sql'), 'utf8'), 'prompt rest\n');
	});
});

const exportedPackage = { 'sources/packages/demo_pkg.pks': packageSpecSource };

exportSuite('exportSchema', 'Export DB Schema into Folder (export_schema.sh)', ctx => {
	for (const client of clients) {
		test(`${client}: exports the whole schema and unzips it into db/<new folder>`, async () => {
			const { p, project, run, calls, logon } = ctx();
			const result = await run({ client, outputs: { 1: base64Zip(exportedPackage) } });

			assert.strictEqual(result.code, 0, out(result));
			const c = calls();
			assert.strictEqual(c.length, 1, out(result));
			assert.strictEqual(c[0].name, client);
			assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
			const target = client === 'sqlplus' ? ':contents' : 'v_content';
			assert.ok(c[0].stdin.includes(`${target} := to_base64(get_zip(p_grant_with_object => false));`), c[0].stdin);
			assert.strictEqual(fs.readFileSync(path.join(project, 'db', `${p.appSchemaFolder}_new`, 'sources/packages/demo_pkg.pks'), 'utf8'), packageSpecSource);
			assert.match(result.plain, /export done/);
		});

		test(`${client}: exports into the db folder of the settings (#139)`, async () => {
			const { p, project, run } = ctx();
			fs.renameSync(path.join(project, 'db'), path.join(project, 'my database'));
			const result = await run({ client, dbFolder: 'my database', outputs: { 1: base64Zip(exportedPackage) } });

			assert.strictEqual(result.code, 0, out(result));
			assert.strictEqual(fs.readFileSync(path.join(project, 'my database', `${p.appSchemaFolder}_new`, 'sources/packages/demo_pkg.pks'), 'utf8'), packageSpecSource);
			assert.ok(!fs.existsSync(path.join(project, 'db')), 'no db folder is created');
		});

		test(`${client}: fails and shows the error when the export raises`, async () => {
			const { run } = ctx();
			const result = await run({ client, scenario: 'ora' });

			assert.notStrictEqual(result.code, 0, out(result));
			assert.match(result.plain, /Error detected on export/);
			assert.match(result.plain, /ORA-00942/);
		});
	}
});

exportSuite('exportObject', 'Export DB Object (current) (export_schema.sh)', ctx => {
	for (const client of clients) {
		test(`${client}: exports only the current object and unzips it into its schema folder`, async () => {
			const { p, project, run, calls, logon } = ctx();
			fs.rmSync(path.join(project, p.packageSpec));
			const result = await run({ client, outputs: { 1: base64Zip(exportedPackage) } });

			assert.strictEqual(result.code, 0, out(result));
			const c = calls();
			assert.strictEqual(c.length, 1, out(result));
			assert.strictEqual(c[0].name, client);
			assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
			assert.ok(c[0].stdin.includes(`to_base64(get_zip(p_folder => 'sources/packages', p_file_name => 'demo_pkg.pks', p_grant_with_object => false));`), c[0].stdin);
			assert.strictEqual(fs.readFileSync(path.join(project, p.packageSpec), 'utf8'), packageSpecSource);
		});

		test(`${client}: fails and shows the error when the export raises`, async () => {
			const { run } = ctx();
			const result = await run({ client, scenario: 'ora' });

			assert.notStrictEqual(result.code, 0, out(result));
			assert.match(result.plain, /Error detected on export/);
		});
	}
});

const exportedStatic = { 'js/demo.js': 'console.log("exported");\n' };

exportSuite('exportStaticFiles', 'Export Static Application Files (export_static_files.sh)', ctx => {
	for (const client of clients) {
		test(`${client}: exports all static files of the app into static/.../src`, async () => {
			const { p, project, run, calls, logon } = ctx();
			const result = await run({ client, outputs: { 1: base64Zip(exportedStatic) } });

			assert.strictEqual(result.code, 0, out(result));
			const c = calls();
			assert.strictEqual(c.length, 1, out(result));
			assert.strictEqual(c[0].name, client);
			assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
			assert.ok(c[0].stdin.includes(`to_base64(get_zip(p_app_id => ${p.appId}));`), c[0].stdin);
			assert.strictEqual(fs.readFileSync(path.join(project, p.staticFile), 'utf8'), exportedStatic['js/demo.js']);
		});

		test(`${client}: fails, shows the error and leaves the files alone when the export raises`, async () => {
			const { p, project, run } = ctx();
			const result = await run({ client, scenario: 'ora' });

			assert.notStrictEqual(result.code, 0, out(result));
			assert.match(result.plain, /Error detected on export/);
			assert.strictEqual(fs.readFileSync(path.join(project, p.staticFile), 'utf8'), staticFileSource);
		});
	}
});

exportSuite('exportCurrentStaticFile', 'Export Static Application File (current) (export_static_files.sh)', ctx => {
	for (const client of clients) {
		test(`${client}: exports only the current static file`, async () => {
			const { p, project, run, calls, logon } = ctx();
			const result = await run({ client, outputs: { 1: base64Zip(exportedStatic) } });

			assert.strictEqual(result.code, 0, out(result));
			const c = calls();
			assert.strictEqual(c.length, 1, out(result));
			assert.strictEqual(c[0].name, client);
			assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
			assert.ok(c[0].stdin.includes(`to_base64(get_zip(p_app_id => ${p.appId}, p_file_name => 'js/demo.js'));`), c[0].stdin);
			assert.strictEqual(fs.readFileSync(path.join(project, p.staticFile), 'utf8'), exportedStatic['js/demo.js']);
		});

		test(`${client}: fails and shows the error when the export raises`, async () => {
			const { run } = ctx();
			const result = await run({ client, scenario: 'ora' });

			assert.notStrictEqual(result.code, 0, out(result));
			assert.match(result.plain, /Error detected on export/);
		});
	}
});

const exportedPluginFile = { [`js/${pluginFileName}.js`]: 'console.log("exported plugin");\n' };

exportSuite('exportPluginFiles', 'Export Plugin Files (export_plugin_files.sh)', ctx => {
	for (const client of clients) {
		test(`${client}: exports all files of the plugin into its src folder`, async () => {
			const { p, project, run, calls, logon } = ctx();
			const result = await run({ client, outputs: { 1: base64Zip(exportedPluginFile) } });

			assert.strictEqual(result.code, 0, out(result));
			const c = calls();
			assert.strictEqual(c.length, 1, out(result));
			assert.strictEqual(c[0].name, client);
			assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
			assert.ok(c[0].stdin.includes(`to_base64(get_plugin_zip(p_app_id => ${p.appId}, p_plugin_name => '${pluginName}'));`), c[0].stdin);
			assert.strictEqual(fs.readFileSync(path.join(project, p.pluginFile), 'utf8'), exportedPluginFile[`js/${pluginFileName}.js`]);
		});

		test(`${client}: fails and shows the error when the export raises`, async () => {
			const { run } = ctx();
			const result = await run({ client, scenario: 'ora' });

			assert.notStrictEqual(result.code, 0, out(result));
			assert.match(result.plain, /Error detected on export/);
		});
	}
});

exportSuite('exportCurrentPluginFile', 'Export Plugin File (current) (export_plugin_files.sh)', ctx => {
	for (const client of clients) {
		test(`${client}: exports only the current plugin file`, async () => {
			const { p, project, run, calls, logon } = ctx();
			const result = await run({ client, outputs: { 1: base64Zip(exportedPluginFile) } });

			assert.strictEqual(result.code, 0, out(result));
			const c = calls();
			assert.strictEqual(c.length, 1, out(result));
			assert.strictEqual(c[0].name, client);
			assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
			assert.ok(c[0].stdin.includes(`to_base64(get_plugin_zip(p_app_id => ${p.appId}, p_plugin_name => '${pluginName}', p_file_name => 'js/${pluginFileName}.js'));`), c[0].stdin);
			assert.strictEqual(fs.readFileSync(path.join(project, p.pluginFile), 'utf8'), exportedPluginFile[`js/${pluginFileName}.js`]);
		});

		test(`${client}: fails and shows the error when the export raises`, async () => {
			const { run } = ctx();
			const result = await run({ client, scenario: 'ora' });

			assert.notStrictEqual(result.code, 0, out(result));
			assert.match(result.plain, /Error detected on export/);
		});
	}
});

exportSuite('removeCurrentStaticFile', 'Remove Static Application File (current) (remove_static_file.sh)', ctx => {
	for (const client of clients) {
		test(`${client}: removes the file (and its .min/.map variants) of the app`, async () => {
			const { p, run, calls, logon } = ctx();
			const result = await run({ client });

			assert.strictEqual(result.code, 0, out(result));
			const c = calls();
			assert.strictEqual(c.length, 1, out(result));
			assert.strictEqual(c[0].name, client);
			assert.deepStrictEqual(c[0].argv, ['-s', '-l', logon]);
			assert.ok(c[0].stdin.includes(`where to_char(application_id) = '${p.appId}'`), c[0].stdin);
			assert.ok(c[0].stdin.includes(`replace(file_name, replace('js/demo.js', '.js')) in ('.js', '.js.map', '.min.js')`), c[0].stdin);
		});

		test(`${client}: fails and shows the error when the client fails`, async () => {
			const { run } = ctx();
			const result = await run({ client, scenario: 'ora' });

			assert.notStrictEqual(result.code, 0, out(result));
			assert.match(result.plain, /ORA-00942/);
		});
	}
});

// the exports that print a ZIP as base64: what the client printed is no archive
for (const { cell, title, file } of [
	{ cell: 'exportSchema', title: 'Export DB Schema into Folder', file: (p: IExportProject) => p.packageSpec },
	{ cell: 'exportStaticFiles', title: 'Export Static Application Files', file: (p: IExportProject) => p.staticFile },
	{ cell: 'exportPluginFiles', title: 'Export Plugin Files', file: (p: IExportProject) => p.pluginFile },
]) {
	exportSuite(cell, `${title}, unreadable export`, ctx => {
		for (const client of clients) {
			test(`${client}: a readable export without files is no error and says that nothing was found`, async () => {
				const { p, project, run } = ctx();
				const before = fs.readFileSync(path.join(project, file(p)), 'utf8');
				const result = await run({ client, outputs: { 1: base64Zip({}) } });

				assert.strictEqual(result.code, 0, out(result));
				assert.match(result.plain, /Nothing found to export/);
				assert.doesNotMatch(out(result), /Error detected|UEsF|zipfile is empty|export done/);
				assert.strictEqual(fs.readFileSync(path.join(project, file(p)), 'utf8'), before);
			});

			test(`${client}: fails, shows the output of the client and leaves the files alone`, async () => {
				const { p, project, run } = ctx();
				const before = fs.readFileSync(path.join(project, file(p)), 'utf8');
				const result = await run({ client, outputs: { 1: 'Error: no logon possible.\n' } });

				assert.notStrictEqual(result.code, 0, out(result));
				assert.match(result.plain, /Error detected on export/);
				assert.match(result.plain, /Error: no logon possible/);
				assert.doesNotMatch(result.plain, /export done/);
				assert.strictEqual(fs.readFileSync(path.join(project, file(p)), 'utf8'), before);
				const left = (fs.readdirSync(project, { recursive: true }) as string[]).filter(f => /\.zip(\.base64)?$/.test(f));
				assert.deepStrictEqual(left, []);
			});
		}
	});
}

// the snapshot is the one of a picked application or module; "all" has * in its place (asserted in a/exports.snapshot.test.ts)
for (const { cell, folder, env } of [
	{ cell: 'exportAPEX', folder: 'apex/02_demo_flex_app/demo_flex_ws/f18003', env: { DBFLOW_APPID: '*', DBFLOW_APPFOLDER: 'apex' } },
	{ cell: 'exportREST', folder: 'rest/02_demo_flex_app/modules/demo', env: { DBFLOW_RESTMODULE: '*', DBFLOW_MODULEFOLDER: 'rest/*/modules' } },
]) {
	suite(`Level B: ${cell}, all of a FLEX project with a numbered schema folder (fake SQL client)`, () => {
		let project: string;
		let sqlcli: IFakeSqlClient;

		setup(() => {
			project = createScriptProject({ [`${folder}/.gitkeep`]: '' });
			sqlcli = createFakeSqlClient();
		});

		teardown(() => {
			sqlcli.dispose();
			fs.rmSync(project, { recursive: true, force: true });
		});

		test('connects as proxy[schema] without the number and exports into the numbered folder', async () => {
			await runSnapshotScript(loadEnvironmentSnapshot(`${cell}.SQLNET.FLEX`), levelBPlaceholders(project, { APP_ID: '18003' }),
				{ cwd: project, env: { ...sqlcli.env('success'), ...env, DBFLOW_DBUSER: 'demo_flex_depl[*]' } });

			const calls = sqlcli.calls();
			assert.deepStrictEqual(calls.map(call => call.argv), [['-s', '-l', `demo_flex_depl[demo_flex_app]/"${password}"@${tns}`]]);
			assert.strictEqual(calls[0].cwd, path.join(project, path.dirname(folder)));
		});
	});
}
