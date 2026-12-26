import * as assert from 'assert';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { IEnvironmentSnapshot, IScriptResult, loadEnvironmentSnapshot, resolveSnapshotArgs, runSnapshotScript, snapshotPath, stripAnsi } from '../../helpers/environmentSnapshot';
import { createFakeSqlClient, IFakeSqlClient, SqlClientScenario } from '../../helpers/fakeSqlClient';
import { testAssetsDir } from '../../helpers/paths';
import { levelBClients, levelBPlaceholders, levelBValues } from '../../helpers/fixtureProjects';
import { createScriptProject } from '../../helpers/testProject';
import { dbFluxSchemaPwd, testPackageSource } from '../../helpers/utplsqlFixtures';

// Level B of the utPLSQL cells: test.sh runs with the environment snapshots of level A
// (a/utplsql.snapshot.test.ts) against the fake SQL client, with sqlplus and SQLcl.

const { tns, appPwd: password } = levelBValues;
const clis = levelBClients;

// the logon argument of a connection user: one argument, the password in literal quotes
const logon = (user: string, pwd: string = password) => `${user}/"${pwd}"@${tns}`;

interface ICellRun {
	snapshot: IEnvironmentSnapshot;
	project: string;
	sqlcli: IFakeSqlClient;
	run(cli: string, options?: { scenario?: SqlClientScenario, perCall?: Record<number, SqlClientScenario>, output?: 'ANSI Console' | 'HTML Report', clientOutput?: string, dbPasses?: string, env?: Record<string, string> }): Promise<IScriptResult>;
}

// sets up a project and the fake client per test for one snapshot
function cellRun(name: string): ICellRun {
	const cell = {} as ICellRun;
	suiteSetup(() => { cell.snapshot = loadEnvironmentSnapshot(name); });
	setup(() => {
		cell.project = createScriptProject({ 'db/.keep': '', ...(cell.snapshot.file ? { [cell.snapshot.file]: testPackageSource } : {}) });
		cell.sqlcli = createFakeSqlClient();
	});
	teardown(() => {
		cell.sqlcli.dispose();
		fs.rmSync(cell.project, { recursive: true, force: true });
	});
	cell.run = (cli, options = {}) => {
		const env: Record<string, string> = { ...cell.sqlcli.env(options.scenario ?? 'success', options.perCall), DBFLOW_SQLCLI: cli };
		if (options.output) {
			env.DBFLOW_TESTOUTPUT = options.output;
		}
		if (options.dbPasses !== undefined) {
			env.DBFLOW_DBPASSES = options.dbPasses;
		}
		if (options.clientOutput) {
			const file = path.join(cell.project, 'client-output.txt');
			fs.writeFileSync(file, options.clientOutput);
			env.FAKE_SQLCLI_OUTPUT = file;
		}
		return runSnapshotScript(cell.snapshot, levelBPlaceholders(cell.project), { cwd: cell.project, env: { ...env, ...options.env } });
	};
	return cell;
}

const junitXml = '<?xml version="1.0"?><testsuites tests="1" failures="0" errors="0"><testsuite name="test_demo_pkg" tests="1"/></testsuites>';
const failedJunitXml = junitXml.replace('failures="0"', 'failures="1"');
const erroredJunitXml = junitXml.replace('errors="0"', 'errors="1"');
// the end of utPLSQL's console report, colored like ut.run(a_color_console => true)
const consoleReport = (failed: number, errored: number) =>
	`demo_pkg\n  run runs [.01 sec]\n\nFinished in .01 seconds\n\x1b[${failed + errored > 0 ? 31 : 32}m3 tests, ${failed} failed, ${errored} errored, 0 disabled, 0 warning(s)\x1b[0m\n`;
const coverageHtml = '<html><body>coverage of demo_pkg</body></html>';
// SQLcl has no bind variable: the block fills v_content and prints it
const contentTarget = (cli: string) => cli === 'sqlplus' ? ':contents' : 'v_content';
// SQLcl answers "set long" of the size a clob needs in sqlplus with a warning, which would end up in the report
const assertNoWarningInReport = (cli: string, stdin: string) => assert.strictEqual(/^\s*set long /m.test(stdin), cli === 'sqlplus');
const base64Output = (content: string) => Buffer.from(content).toString('base64') + '\n';

suite('Level B: Execute utPLSQL tests / SQLNET (test.sh, fake SQL client)', () => {
	suite('SINGLE', () => {
		const cell = cellRun('executeTests.SQLNET.SINGLE');

		for (const cli of clis) {
			test(`${cli}, ANSI Console: runs all tests of the schema with one quoted logon argument`, async () => {
				const result = await cell.run(cli);

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.strictEqual(calls[0].name, cli);
				assert.deepStrictEqual(calls[0].argv, ['-s', '-l', logon('demo')]);
				assert.match(calls[0].stdin, /exec ut\.run\(a_color_console => true\);/);
				assert.match(calls[0].stdin, /dbms_utility\.compile_schema\(schema => USER/);
				assert.ok(fs.existsSync(path.join(cell.project, 'tests/results/demo_test_console.log')));
			});

			test(`${cli}, HTML Report: exports the full JUnit result into tests/results`, async () => {
				const result = await cell.run(cli, { output: 'HTML Report', clientOutput: base64Output(junitXml) });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.strictEqual(calls[0].name, cli);
				assert.deepStrictEqual(calls[0].argv, ['-s', '-l', logon('demo')]);
				assert.ok(calls[0].stdin.includes(`${contentTarget(cli)} := to_base64(clob_to_blob(get_junit_full_xml()));`), calls[0].stdin);
				assertNoWarningInReport(cli, calls[0].stdin);
				assert.strictEqual(fs.readFileSync(path.join(cell.project, 'tests/results/demo_test_junit.xml'), 'utf8'), junitXml);
			});

			test(`${cli}, ANSI Console: fails when the client fails`, async () => {
				const result = await cell.run(cli, { scenario: 'ora' });

				assert.match(result.plain, /ORA-00942/);
				assert.notStrictEqual(result.code, 0, result.plain);
			});

			test(`${cli}, ANSI Console: passing tests succeed, a failed or errored test fails the task`, async () => {
				const passed = await cell.run(cli, { clientOutput: consoleReport(0, 0) });
				assert.strictEqual(passed.code, 0, passed.plain);
				assert.doesNotMatch(passed.plain, /Tests failed/);

				for (const [failed, errored] of [[1, 0], [0, 2]]) {
					const result = await cell.run(cli, { clientOutput: consoleReport(failed, errored) });

					assert.strictEqual(result.code, 1, result.plain);
					assert.ok(result.plain.includes(`Tests failed on demo: ${failed} failed, ${errored} errored`), result.plain);
				}
			});

			test(`${cli}, ANSI Console: fails when ut.run raises an error, although the client exits 0`, async () => {
				const result = await cell.run(cli, { clientOutput: "PLS-00201: identifier 'UT.RUN' must be declared\n" });

				assert.strictEqual(result.code, 1, result.plain);
				assert.match(result.plain, /Tests did not run on demo/);
			});

			test(`${cli}, ANSI Console: an ORA error that a passing test prints does not fail the task`, async () => {
				const result = await cell.run(cli, { clientOutput: 'ORA-20001: expected by the test\n' + consoleReport(0, 0) });

				assert.strictEqual(result.code, 0, result.plain);
			});

			test(`${cli}, HTML Report: a failed or errored test fails the task and keeps the report`, async () => {
				for (const [xml, message] of [[failedJunitXml, '1 failed, 0 errored'], [erroredJunitXml, '0 failed, 1 errored']]) {
					const result = await cell.run(cli, { output: 'HTML Report', clientOutput: base64Output(xml) });

					assert.strictEqual(result.code, 1, result.plain);
					assert.ok(result.plain.includes(`Tests failed on demo: ${message}`), result.plain);
					assert.strictEqual(fs.readFileSync(path.join(cell.project, 'tests/results/demo_test_junit.xml'), 'utf8'), xml);
				}
			});

			test(`${cli}, HTML Report: reports an ORA error of the export and fails`, async () => {
				const result = await cell.run(cli, { scenario: 'ora', output: 'HTML Report' });

				assert.match(result.plain, /Error detected on export/);
				assert.match(result.plain, /ORA-00942/);
				assert.notStrictEqual(result.code, 0, result.plain);
				assert.ok(!fs.existsSync(path.join(cell.project, 'tests/results/demo_test_junit.xml')));
			});
		}
	});

	suite('MULTI', () => {
		const cell = cellRun('executeTests.SQLNET.MULTI');

		for (const cli of clis) {
			test(`${cli}: connects to every picked schema through the proxy, each with one logon argument`, async () => {
				const result = await cell.run(cli);

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				assert.match(result.plain, /^Schemas: +demo_multi_depl\[demo_multi_data\] demo_multi_depl\[demo_multi_logic\] demo_multi_depl\[demo_multi_app\]$/m);
				assert.deepStrictEqual(cell.sqlcli.calls().map(call => call.argv), [
					['-s', '-l', logon('demo_multi_depl[demo_multi_data]')],
					['-s', '-l', logon('demo_multi_depl[demo_multi_logic]')],
					['-s', '-l', logon('demo_multi_depl[demo_multi_app]')],
				]);
			});

			test(`${cli}: the console log of each schema names its own connection`, async () => {
				const result = await cell.run(cli);

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				for (const schema of ['data', 'logic', 'app']) {
					const log = stripAnsi(fs.readFileSync(path.join(cell.project, `tests/results/demo_multi_${schema}_test_console.log`), 'utf8'));
					assert.deepStrictEqual(log.match(/Executing tests on Connection \S+/g), [`Executing tests on Connection demo_multi_depl[demo_multi_${schema}]@${tns}`]);
				}
			});

			test(`${cli}: the password list keeps an empty field and a password with a space in their place`, async () => {
				// DBFLOW_DBPASSES holds one password per connection, separated by °; the last one is empty
				const result = await cell.run(cli, { dbPasses: `""°"${password}"°` });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				assert.deepStrictEqual(cell.sqlcli.calls().map(call => call.argv), [
					['-s', '-l', `demo_multi_depl[demo_multi_data]/""@${tns}`],
					['-s', '-l', logon('demo_multi_depl[demo_multi_logic]')],
					['-s', '-l', `demo_multi_depl[demo_multi_app]/@${tns}`],
				]);
			});

			test(`${cli}: under the C locale every schema gets its own password`, async () => {
				// ° is two bytes in UTF-8; split per byte, the passwords and connections would drift apart
				const result = await cell.run(cli, { dbPasses: '"pw data"°"pw logic"°"pw app"', env: { LC_ALL: 'C', LANG: 'C' } });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				assert.deepStrictEqual(cell.sqlcli.calls().map(call => call.argv), [
					['-s', '-l', logon('demo_multi_depl[demo_multi_data]', 'pw data')],
					['-s', '-l', logon('demo_multi_depl[demo_multi_logic]', 'pw logic')],
					['-s', '-l', logon('demo_multi_depl[demo_multi_app]', 'pw app')],
				]);
			});

			test(`${cli}: a password with * is not expanded to file names`, async () => {
				// unsplit by a glob, "a*" would match this file in the working directory
				fs.writeFileSync(path.join(cell.project, '"abc"'), '');
				const result = await cell.run(cli, { dbPasses: '"a*"°"a*"°"a*"' });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				assert.deepStrictEqual(cell.sqlcli.calls().map(call => call.argv[2]),
					['data', 'logic', 'app'].map(schema => logon(`demo_multi_depl[demo_multi_${schema}]`, 'a*')));
			});

			test(`${cli}: fails when one of the schemas fails, and still runs the others`, async () => {
				const result = await cell.run(cli, { perCall: { 2: 'ora' } });

				assert.strictEqual(cell.sqlcli.calls().length, 3, result.plain);
				assert.notStrictEqual(result.code, 0, result.plain);
			});
		}
	});

	suite('FLEX', () => {
		const cell = cellRun('executeTests.SQLNET.FLEX');

		for (const cli of clis) {
			test(`${cli}: connects to the folder schemas through the proxy, results named after the schema`, async () => {
				const result = await cell.run(cli, { output: 'HTML Report', clientOutput: base64Output(junitXml) });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				assert.deepStrictEqual(cell.sqlcli.calls().map(call => call.argv), [
					['-s', '-l', logon('demo_flex_depl[demo_flex_data]')],
					['-s', '-l', logon('demo_flex_depl[demo_flex_app]')],
				]);
				assert.ok(fs.existsSync(path.join(cell.project, 'tests/results/demo_flex_data_test_junit.xml')));
				assert.ok(fs.existsSync(path.join(cell.project, 'tests/results/demo_flex_app_test_junit.xml')));
			});
		}
	});

	suite('dbFlux MULTI with a schema secret', () => {
		const cell = cellRun('executeTests.SQLNET.dbFlux-MULTI');

		for (const cli of clis) {
			test(`${cli}: each connection gets its own password`, async () => {
				const result = await cell.run(cli);

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				assert.deepStrictEqual(cell.sqlcli.calls().map(call => call.argv), [
					['-s', '-l', logon('demo_multi_data', dbFluxSchemaPwd)],
					['-s', '-l', logon('demo_multi_depl[demo_multi_logic]')],
					['-s', '-l', logon('demo_multi_depl[demo_multi_app]')],
				]);
			});
		}
	});
});

suite('Level B: Execute utPLSQL test with current Package / SQLNET (test.sh, fake SQL client)', () => {
	suite('SINGLE', () => {
		const cell = cellRun('executeTestPackage.SQLNET.SINGLE');

		for (const cli of clis) {
			test(`${cli}, ANSI Console: runs the tests of the current package`, async () => {
				const result = await cell.run(cli);

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.strictEqual(calls[0].name, cli);
				assert.deepStrictEqual(calls[0].argv, ['-s', '-l', logon('demo')]);
				assert.match(calls[0].stdin, /exec ut\.run\('test_demo_pkg', a_color_console => true\);/);
			});

			test(`${cli}, HTML Report: exports the JUnit result of the current package`, async () => {
				const result = await cell.run(cli, { output: 'HTML Report', clientOutput: base64Output(junitXml) });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.strictEqual(calls[0].name, cli);
				assert.ok(calls[0].stdin.includes(`${contentTarget(cli)} := to_base64(clob_to_blob(get_junit_part_xml('test_demo_pkg')));`), calls[0].stdin);
				assertNoWarningInReport(cli, calls[0].stdin);
				assert.strictEqual(fs.readFileSync(path.join(cell.project, 'tests/results/demo_test_junit.xml'), 'utf8'), junitXml);
			});

			test(`${cli}: fails when the client fails`, async () => {
				const result = await cell.run(cli, { scenario: 'ora' });

				assert.match(result.plain, /ORA-00942/);
				assert.notStrictEqual(result.code, 0, result.plain);
			});
		}
	});

	suite('MULTI', () => {
		const cell = cellRun('executeTestPackage.SQLNET.MULTI');

		for (const cli of clis) {
			test(`${cli}: runs the selected test method through the proxy user`, async () => {
				const result = await cell.run(cli);

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.deepStrictEqual(calls[0].argv, ['-s', '-l', logon('demo_multi_depl[demo_multi_app]')]);
				assert.match(calls[0].stdin, /exec ut\.run\('test_demo_pkg\.run_runs', a_color_console => true\);/);
			});
		}
	});

	suite('FLEX', () => {
		const cell = cellRun('executeTestPackage.SQLNET.FLEX');

		for (const cli of clis) {
			test(`${cli}: runs the current package through the proxy user`, async () => {
				const result = await cell.run(cli);

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.deepStrictEqual(calls[0].argv, ['-s', '-l', logon('demo_flex_depl[demo_flex_app]')]);
				assert.match(calls[0].stdin, /exec ut\.run\('test_demo_pkg', a_color_console => true\);/);
			});
		}
	});
});

suite('Level B: Execute utPLSQL code coverage for current Package / SQLNET (test.sh, fake SQL client)', () => {
	suite('SINGLE', () => {
		const cell = cellRun('executeTestPackageWithCodeCoverage.SQLNET.SINGLE');

		for (const cli of clis) {
			test(`${cli}: exports the coverage report of the picked packages`, async () => {
				const result = await cell.run(cli, { clientOutput: base64Output(coverageHtml) });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.strictEqual(calls[0].name, cli);
				assert.deepStrictEqual(calls[0].argv, ['-s', '-l', logon('demo')]);
				assert.ok(calls[0].stdin.includes(`${contentTarget(cli)} := to_base64(clob_to_blob(get_coverage_part_html('test_demo_pkg', 'demo_pkg|demo_broken_pkg')));`), calls[0].stdin);
				assertNoWarningInReport(cli, calls[0].stdin);
				assert.strictEqual(fs.readFileSync(path.join(cell.project, 'tests/results/demo_test_coverage.html'), 'utf8'), coverageHtml);
			});

			test(`${cli}: reports an ORA error of the coverage export and fails`, async () => {
				const result = await cell.run(cli, { scenario: 'ora' });

				assert.match(result.plain, /Error detected on export/);
				assert.match(result.plain, /ORA-00942/);
				assert.notStrictEqual(result.code, 0, result.plain);
				assert.ok(!fs.existsSync(path.join(cell.project, 'tests/results/demo_test_coverage.html')));
			});
		}
	});

	suite('MULTI', () => {
		const cell = cellRun('executeTestPackageWithCodeCoverage.SQLNET.MULTI');

		for (const cli of clis) {
			test(`${cli}: exports the coverage report through the proxy user, named after the schema`, async () => {
				const result = await cell.run(cli, { clientOutput: base64Output(coverageHtml) });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.deepStrictEqual(calls[0].argv, ['-s', '-l', logon('demo_multi_depl[demo_multi_app]')]);
				assert.match(calls[0].stdin, /get_coverage_part_html\('test_demo_pkg', 'demo_pkg'\)/);
				assert.ok(fs.existsSync(path.join(cell.project, 'tests/results/demo_multi_app_test_coverage.html')));
			});
		}
	});
	suite('FLEX', () => {
		const cell = cellRun('executeTestPackageWithCodeCoverage.SQLNET.FLEX');

		for (const cli of clis) {
			test(`${cli}: exports the coverage report through the proxy user, named after the schema without its number`, async () => {
				const result = await cell.run(cli, { clientOutput: base64Output(coverageHtml) });

				assert.strictEqual(result.code, 0, result.stdout + result.stderr);
				const calls = cell.sqlcli.calls();
				assert.strictEqual(calls.length, 1, result.stdout);
				assert.deepStrictEqual(calls[0].argv, ['-s', '-l', logon('demo_flex_depl[demo_flex_app]')]);
				assert.match(calls[0].stdin, /get_coverage_part_html\('test_demo_pkg', 'demo_pkg'\)/);
				assert.strictEqual(fs.readFileSync(path.join(cell.project, 'tests/results/demo_flex_app_test_coverage.html'), 'utf8'), coverageHtml);
			});
		}
	});
});

suite('Level B: the level C replay passes the same script arguments (replay_args)', () => {
	const replayLib = path.join(testAssetsDir, 'c', 'lib', 'replay.sh');

	for (const name of ['executeTests.SQLNET.MULTI', 'executeTests.SQLNET.dbFlux-MULTI', 'compileFile.SQLNET']) {
		test(name, async () => {
			const values = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-args-')), 'values.json');
			fs.writeFileSync(values, JSON.stringify({ WORKSPACE: '/w', TNS: tns, APP_PWD: password }));
			const stdout = await new Promise<string>((resolve, reject) => execFile('bash', ['-c', 'source "$1"; replay_args "$2" "$3"', 'test', replayLib, snapshotPath(name), values],
				(error, out, err) => error ? reject(new Error(err)) : resolve(out)));
			fs.rmSync(path.dirname(values), { recursive: true, force: true });

			const args = stdout.split('\0').filter(arg => arg !== '');
			assert.deepStrictEqual(args, resolveSnapshotArgs(loadEnvironmentSnapshot(name), { WORKSPACE: '/w', TNS: tns, APP_PWD: password }));
		});
	}
});
