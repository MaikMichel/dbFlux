import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { apexExportFiles } from '../../helpers/compileCells';
import { IEnvironmentSnapshot, loadEnvironmentSnapshot, runSnapshotScript } from '../../helpers/environmentSnapshot';
import { createFakeSqlClient, IFakeSqlClient, SqlClientScenario } from '../../helpers/fakeSqlClient';
import { problemMatcherRegexp } from '../../helpers/commandDriver';
import { levelBClients, levelBPlaceholders, levelBValues } from '../../helpers/fixtureProjects';
import { shellDir } from '../../helpers/paths';
import { createScriptProject, writeProjectFiles } from '../../helpers/testProject';

// Level B of the SQLNET cells of a/compileCells.snapshot.test.ts: the scripts run with the
// snapshots against the fake SQL client, once with sqlplus and once with SQLcl behaviour.
// The passwords have a space: each must arrive as one logon argument user/"abc defg"@tns.

const { tns, appPwd, adminPwd } = levelBValues;
const clients = levelBClients;

interface ICompileCase {
	snapshot: string;
	logon: string[];        // argv after -s -l
	movedTo?: string;       // static and plugin upload files end up in dist
	reference?: string;     // printed after the upload
	installs?: { app: string, workspace: string };   // install.sql: the target of the import
}

const compileCases: ICompileCase[] = [
	{ snapshot: 'compileFile.SQLNET', logon: [`demo/"${appPwd}"@${tns}`] },
	{ snapshot: 'compileFile.SQLNET.dbFlux-single', logon: [`demo/"${appPwd}"@${tns}`] },
	{ snapshot: 'compileFile.SQLNET.multi', logon: [`demo_multi_depl[demo_multi_app]/"${appPwd}"@${tns}`] },
	{ snapshot: 'compileFile.SQLNET.flex', logon: [`demo_flex_depl[demo_flex_app]/"${appPwd}"@${tns}`] },
	{ snapshot: 'compileFile.SQLNET.setup', logon: [`sys/"${adminPwd}"@${tns}`, 'as', 'sysdba'] },
	{ snapshot: 'compileFile.SQLNET.static-js', logon: [`demo/"${appPwd}"@${tns}`], movedTo: 'static/f18001/dist/js/demo.js.sql', reference: '#APP_FILES#js/demo#MIN#.js' },
	{ snapshot: 'compileFile.SQLNET.static-css', logon: [`demo/"${appPwd}"@${tns}`], movedTo: 'static/f18001/dist/css/demo.css.sql', reference: '#APP_FILES#css/demo#MIN#.css' },
	{ snapshot: 'compileFile.SQLNET.static-file', logon: [`demo/"${appPwd}"@${tns}`], movedTo: 'static/f18001/dist/img/logo.svg.sql', reference: '#APP_FILES#img/logo.svg' },
	{ snapshot: 'compileFile.SQLNET.plugin-file', logon: [`demo/"${appPwd}"@${tns}`], movedTo: 'plugin/f18001/DEMO_PLUGIN/dist/demo_plugin.png.sql', reference: '#PLUGIN_FILES#demo_plugin.png' },
	{ snapshot: 'compileFile.SQLNET.static-file-flex', logon: [`demo_flex_depl[demo_flex_app]/"${appPwd}"@${tns}`], movedTo: 'static/demo_flex_app/demo_flex_ws/f18003/dist/img/logo.svg.sql', reference: '#APP_FILES#img/logo.svg' },
	{ snapshot: 'compileFile.SQLNET.plugin-file-flex', logon: [`demo_flex_depl[demo_flex_app]/"${appPwd}"@${tns}`], movedTo: 'plugin/demo_flex_app/demo_flex_ws/f18003/DEMO_PLUGIN/dist/demo_plugin.png.sql', reference: '#PLUGIN_FILES#demo_plugin.png' },
	{ snapshot: 'compileFile.SQLNET.install', logon: [`demo/"${appPwd}"@${tns}`], installs: { app: '18001', workspace: 'demo' } },
	{ snapshot: 'compileFile.SQLNET.install-flex', logon: [`demo_flex_depl[demo_flex_app]/"${appPwd}"@${tns}`], installs: { app: '18003', workspace: 'demo_flex_ws' } },
	{ snapshot: 'compileFile.SQLNET.rest-module', logon: [`demo/"${appPwd}"@${tns}`] },
	{ snapshot: 'compileFile.SQLNET.rest-module-flex', logon: [`demo_flex_depl[demo_flex_app]/"${appPwd}"@${tns}`] },
	{ snapshot: 'compileFile.SQLNET.report', logon: [`demo_multi_depl[demo_multi_data]/"${appPwd}"@${tns}`] },
];

for (const c of compileCases) {
	for (const cli of clients) {
		suite(`Level B: ${c.snapshot} with ${cli} (deploy.sh, fake SQL client)`, () => {
			let snapshot: IEnvironmentSnapshot;
			let root: string;
			let project: string;
			let sqlcli: IFakeSqlClient;

			suiteSetup(() => { snapshot = loadEnvironmentSnapshot(c.snapshot); });

			setup(() => {
				// below a folder src/: moving an upload to dist/ must not touch it
				root = createScriptProject({ [`src/project/${snapshot.file!}`]: 'prompt the file\n' });
				project = path.join(root, 'src/project');
				if (c.installs) {
					writeProjectFiles(project, apexExportFiles(snapshot.file!, c.installs.app));
				}
				sqlcli = createFakeSqlClient();
			});

			teardown(() => {
				sqlcli.dispose();
				fs.rmSync(root, { recursive: true, force: true });
			});

			const run = (scenario: SqlClientScenario) => runSnapshotScript(snapshot, levelBPlaceholders(project),
				{ cwd: project, env: { ...sqlcli.env(scenario), DBFLOW_SQLCLI: cli } });

			test('connects once with one quoted logon argument and runs the file', async () => {
				const result = await run('success');

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = sqlcli.calls();
				assert.deepStrictEqual(calls.map(call => [call.name, call.argv]), [[cli, ['-s', '-l', ...c.logon]]]);
				if (c.installs) {
					// install.sql includes its files relative to its own folder
					assert.strictEqual(calls[0].cwd, path.join(project, path.dirname(snapshot.file!)));
					assert.ok(calls[0].stdin.includes('@"install.sql"'), calls[0].stdin);
					assert.ok(calls[0].stdin.includes(`apex_application_install.set_workspace('${c.installs.workspace}');`), calls[0].stdin);
					assert.ok(calls[0].stdin.includes(`apex_application_install.set_application_id(${c.installs.app});`), calls[0].stdin);
				} else {
					assert.ok(calls[0].stdin.includes(`@"${path.join(project, snapshot.file!)}"`), calls[0].stdin);
				}
				assert.doesNotMatch(result.plain, /Error when executing/);
				if (c.movedTo) {
					assert.ok(fs.existsSync(path.join(project, c.movedTo)), `moved to ${c.movedTo}`);
					assert.ok(!fs.existsSync(path.join(project, snapshot.file!)));
					assert.ok(result.plain.includes(`Reference file by using: ${c.reference}`), result.plain);
				}
			});

			test('compile errors reach the problem matcher', async () => {
				const result = await run('pls');

				const match = result.plain.match(problemMatcherRegexp('dbflux-plsql'));
				assert.ok(match, result.plain);
				assert.deepStrictEqual([match[1], match[2], match[3], match[4], match[5]], ['ERROR', 'PLS-00103', 'db/demo/sources/packages/demo_pkg.pks', '3', '5']);
			});

			test('a failing client run exits non-zero and reports the error', async () => {
				const result = await run('ora');

				assert.notStrictEqual(result.code, 0, result.plain);
				assert.match(result.plain, /ORA-00942/);
				assert.match(result.plain, /Error when executing/);
				if (c.movedTo) {
					assert.ok(fs.existsSync(path.join(project, snapshot.file!)), 'the upload file stays in src');
				}
			});
		});
	}
}

const triggerCases = [
	{ snapshot: 'runTrigger.SQLNET', mode: 'SINGLE', folder: 'demo', user: 'demo' },
	{ snapshot: 'runTrigger.SQLNET.multi', mode: 'MULTI', folder: 'demo_multi_app', user: 'demo_multi_depl[demo_multi_app]' },
	{ snapshot: 'runTrigger.SQLNET.flex', mode: 'FLEX', folder: '02_demo_flex_app', user: 'demo_flex_depl[demo_flex_app]' },
];

for (const [t, cli] of triggerCases.flatMap(c => clients.map(client => [c, client] as const))) {
	suite(`Level B: Run trigger for current File, ${t.mode}, with ${cli} (deploy.sh, fake SQL client)`, () => {
		let snapshot: IEnvironmentSnapshot;
		let project: string;
		let sqlcli: IFakeSqlClient;
		const logon = `${t.user}/"${appPwd}"@${tns}`;

		suiteSetup(() => { snapshot = loadEnvironmentSnapshot(t.snapshot); });

		setup(() => {
			project = createScriptProject({ [snapshot.file!]: 'prompt the file\n', [`db/${t.folder}/scripts/after_compile.sql`]: 'prompt after\n' });
			sqlcli = createFakeSqlClient();
		});

		teardown(() => {
			sqlcli.dispose();
			fs.rmSync(project, { recursive: true, force: true });
		});

		test('skips the file, writes and runs the method result, then runs the trigger file with its parameters', async () => {
			const result = await runSnapshotScript(snapshot, levelBPlaceholders(project), { cwd: project, env: { ...sqlcli.env('success'), DBFLOW_SQLCLI: cli } });

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			const calls = sqlcli.calls();
			assert.deepStrictEqual(calls.map(call => [call.name, call.argv]), [[cli, ['-s', '-l', logon]], [cli, ['-s', '-l', logon]], [cli, ['-s', '-l', logon]]]);

			// 1: the method result is written to the target file, the way the client prints a clob
			// SQLcl answers "set long" of that size with a warning, which would end up in the file
			assert.strictEqual(/^\s*set long /m.test(calls[0].stdin), cli === 'sqlplus');
			assert.ok(calls[0].stdin.includes(cli === 'sqlplus' ? ':contents := demo_pkg.get_script;' : 'print_clob_to_output(demo_pkg.get_script);'), calls[0].stdin);
			assert.strictEqual(fs.readFileSync(path.join(project, `db/${t.folder}/scripts/generated.sql`), 'utf8'), sqlcli.cannedOutput('success'));
			// 2: the target file runs, 3: the custom trigger run with its quoted parameters
			assert.ok(calls[1].stdin.includes(`@db/${t.folder}/scripts/generated.sql`), calls[1].stdin);
			assert.ok(calls[2].stdin.includes(`@db/${t.folder}/scripts/after_compile.sql "first value" "second"`), calls[2].stdin);
			assert.ok(!calls.some(call => call.stdin.includes(`@"${path.join(project, snapshot.file!)}"`)), 'the file itself is not compiled');
		});

		const runWith = (perCall: Record<number, SqlClientScenario>) => runSnapshotScript(snapshot, levelBPlaceholders(project),
			{ cwd: project, env: { ...sqlcli.env('success', perCall), DBFLOW_SQLCLI: cli } });

		test('a failing method call fails, shows the error and does not run the written file', async () => {
			const result = await runWith({ 1: 'ora' });

			assert.notStrictEqual(result.code, 0, result.plain);
			assert.match(result.plain, /ORA-00942/);
			assert.ok(!sqlcli.calls().some(call => call.stdin.includes(`@db/${t.folder}/scripts/generated.sql`)), 'the error text is not run as a script');
			assert.strictEqual(sqlcli.calls().length, 2, 'the custom trigger run still runs');
		});

		test('a missing trigger file fails, the other custom trigger runs still run', async () => {
			const [missing, present] = [`@db/${t.folder}/scripts/missing.sql "first value"`, `@db/${t.folder}/scripts/after_compile.sql`];
			const conn = `${t.user}/"${appPwd}"@${tns}`;
			const result = await runSnapshotScript(snapshot, levelBPlaceholders(project),
				{ cwd: project, env: { ...sqlcli.env('success'), DBFLOW_SQLCLI: cli, DBFLOW_CONN_RUNS: `${conn}°${conn}`, DBFLOW_FILE_RUNS: `${missing}°${present}` } });

			assert.notStrictEqual(result.code, 0, result.plain);
			assert.ok(result.plain.includes(`Error when running ${missing}`), result.plain);
			assert.ok(sqlcli.calls()[3].stdin.includes(present), 'the second custom trigger run');
			assert.ok(!result.plain.includes(`Error when running ${present}`), result.plain);
		});

		for (const [call, what] of [[2, 'written file'], [3, 'custom trigger run']] as const) {
			test(`a failing ${what} fails`, async () => {
				const result = await runWith({ [call]: 'ora' });

				assert.notStrictEqual(result.code, 0, result.plain);
				assert.strictEqual(sqlcli.calls().length, 3);
			});
		}
	});
}

for (const cli of clients) {
	suite(`Level B: Compile selected Schemas with ${cli} (compile.sh, fake SQL client)`, () => {
		let project: string;
		let sqlcli: IFakeSqlClient;

		setup(() => {
			project = createScriptProject({});
			sqlcli = createFakeSqlClient();
		});

		teardown(() => {
			sqlcli.dispose();
			fs.rmSync(project, { recursive: true, force: true });
		});

		const run = (name: string, scenario: SqlClientScenario, perCall: Record<number, SqlClientScenario> = {}, env: Record<string, string> = {}) => runSnapshotScript(loadEnvironmentSnapshot(name), levelBPlaceholders(project),
			{ cwd: project, env: { ...sqlcli.env(scenario, perCall), DBFLOW_SQLCLI: cli, ...env } });

		test('SINGLE: compiles the invalid objects of the one schema', async () => {
			const result = await run('compileSchemas.SQLNET', 'success');

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			const calls = sqlcli.calls();
			assert.deepStrictEqual(calls.map(call => [call.name, call.argv]), [[cli, ['-s', '-l', `demo/"${appPwd}"@${tns}`]]]);
			assert.ok(calls[0].stdin.includes('dbms_utility.compile_schema(schema => USER, compile_all => false);'), calls[0].stdin);
		});

		test('MULTI: one connection per schema, each with its password as one argument', async () => {
			const result = await run('compileSchemas.SQLNET.multi', 'success');

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			assert.deepStrictEqual(sqlcli.calls().map(call => call.argv), ['data', 'logic', 'app'].map(schema =>
				['-s', '-l', `demo_multi_depl[demo_multi_${schema}]/"${appPwd}"@${tns}`]));
		});

		test('MULTI: the password list keeps an empty field and a password with a space in their place', async () => {
			// DBFLOW_DBPASSES holds one password per connection, separated by °; the last one is empty
			const result = await run('compileSchemas.SQLNET.multi', 'success', {}, { DBFLOW_DBPASSES: `""°"${appPwd}"°` });

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			assert.deepStrictEqual(sqlcli.calls().map(call => call.argv), [
				['-s', '-l', `demo_multi_depl[demo_multi_data]/""@${tns}`],
				['-s', '-l', `demo_multi_depl[demo_multi_logic]/"${appPwd}"@${tns}`],
				['-s', '-l', `demo_multi_depl[demo_multi_app]/@${tns}`],
			]);
		});

		test('MULTI: under the C locale every schema gets its own password', async () => {
			// ° is two bytes in UTF-8; split per byte, the passwords and connections would drift apart
			const result = await run('compileSchemas.SQLNET.multi', 'success', {}, { DBFLOW_DBPASSES: '"pw data"°"pw logic"°"pw app"', LC_ALL: 'C', LANG: 'C' });

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			assert.deepStrictEqual(sqlcli.calls().map(call => call.argv), ['data', 'logic', 'app'].map(schema =>
				['-s', '-l', `demo_multi_depl[demo_multi_${schema}]/"pw ${schema}"@${tns}`]));
		});

		test('MULTI: a password with * is not expanded to file names', async () => {
			// unsplit by a glob, "a*" would match this file in the working directory
			fs.writeFileSync(path.join(project, '"abc"'), '');
			const result = await run('compileSchemas.SQLNET.multi', 'success', {}, { DBFLOW_DBPASSES: '"a*"°"a*"°"a*"' });

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			assert.deepStrictEqual(sqlcli.calls().map(call => call.argv), ['data', 'logic', 'app'].map(schema =>
				['-s', '-l', `demo_multi_depl[demo_multi_${schema}]/"a*"@${tns}`]));
		});

		test('FLEX: one connection per numbered schema folder, through the proxy user without the number', async () => {
			const result = await run('compileSchemas.SQLNET.flex', 'success');

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			assert.deepStrictEqual(sqlcli.calls().map(call => call.argv), ['data', 'app'].map(schema =>
				['-s', '-l', `demo_flex_depl[demo_flex_${schema}]/"${appPwd}"@${tns}`]));
		});

		test('FLEX: the problem lines name the numbered schema folder', async () => {
			fs.mkdirSync(path.join(project, 'db/01_demo_flex_data'), { recursive: true });
			fs.mkdirSync(path.join(project, 'db/02_demo_flex_app'), { recursive: true });
			const result = await run('compileSchemas.SQLNET.flex', 'success');

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			const folders = sqlcli.calls().map(call => [...new Set(call.stdin.match(/'db\/[^/]*\//g))]);
			assert.deepStrictEqual(folders, [["'db/01_demo_flex_data/"], ["'db/02_demo_flex_app/"]]);
		});

		// dbFlow's project generator (-g) leaves an empty db/<schema> next to the numbered folder
		for (const [title, files, folder] of [
			['an empty folder of the schema: the numbered one with the sources is named', { 'db/demo_flex_app/sources/packages/.gitkeep': '', 'db/02_demo_flex_app/sources/packages/demo_pkg.pks': '' }, '02_demo_flex_app'],
			['an empty numbered folder: the one of the schema with the sources is named', { 'db/02_demo_flex_app/.gitkeep': '', 'db/demo_flex_app/sources/packages/demo_pkg.pks': '' }, 'demo_flex_app'],
			['two numbered folders, the first is empty: the one with the sources is named', { 'db/02_demo_flex_app/.gitkeep': '', 'db/10_demo_flex_app/sources/packages/demo_pkg.pks': '' }, '10_demo_flex_app'],
		] as [string, Record<string, string>, string][]) {
			test(`FLEX, ${title} by the problem lines`, async () => {
				writeProjectFiles(project, files);
				const result = await run('compileSchemas.SQLNET.flex', 'success');

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				assert.deepStrictEqual([...new Set(sqlcli.calls()[1].stdin.match(/'db\/[^/]*\//g))], [`'db/${folder}/`]);
			});
		}

		test('without a folder of the schema, the problem lines name the schema', async () => {
			const result = await run('compileSchemas.SQLNET.flex', 'success');

			assert.strictEqual(result.code, 0, result.stdout + result.stderr);
			assert.deepStrictEqual(sqlcli.calls().map(call => [...new Set(call.stdin.match(/'db\/[^/]*\//g))]), [["'db/demo_flex_data/"], ["'db/demo_flex_app/"]]);
		});

		test('compile errors reach the problem matcher', async () => {
			const result = await run('compileSchemas.SQLNET', 'pls');

			const match = result.plain.match(problemMatcherRegexp('dbflux-plsql-all'));
			assert.ok(match, result.plain);
			assert.strictEqual(match[3], 'db/demo/sources/packages/demo_pkg.pks');
		});

		test('an error of compile_schema ends the connection with a failure (#145)', async () => {
			await run('compileSchemas.SQLNET', 'success');

			const { stdin } = sqlcli.calls()[0];
			const stop = stdin.indexOf('\nwhenever sqlerror exit failure\n');
			assert.ok(stop >= 0 && stop < stdin.indexOf('dbms_utility.compile_schema'), stdin);
		});

		test('a failing connection exits non-zero, the other schemas are still compiled', async () => {
			const result = await run('compileSchemas.SQLNET.multi', 'success', { 2: 'ora' });

			assert.notStrictEqual(result.code, 0, result.plain);
			assert.strictEqual(sqlcli.calls().length, 3);
			assert.match(result.plain, /ORA-00942/);
		});
	});
}

suite('Level B: exit code of a SQL error (#145)', () => {
	// the OS cuts sql.sqlcode to 8 bits: ORA-01536 would exit 0
	test('no script exits with sql.sqlcode', () => {
		const scripts = fs.readdirSync(shellDir).filter(file => file.endsWith('.sh'));
		assert.ok(scripts.length > 0);
		assert.deepStrictEqual(scripts.filter(file => /exit\s+sql\.sqlcode/i.test(fs.readFileSync(path.join(shellDir, file), 'utf8'))), []);
	});
});
