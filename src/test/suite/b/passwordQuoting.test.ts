import * as assert from 'assert';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const shellDir = path.resolve(__dirname, '../../../../dist/shell');

const password = 'abc defg';
const logon = 'user/"abc defg"@tns';

interface ICliCall {
	args: string[];
	stdin: string;
}

// fake DBFLOW_SQLCLI: records argv (NUL separated) and stdin of every call and exits 0
const fakeCli = `#!/usr/bin/env bash
dir="$(dirname "$0")/calls"
mkdir -p "$dir"
n=$(ls "$dir" | grep -c '\\.args$')
printf '%s\\0' "$@" > "$dir/$n.args"
cat > "$dir/$n.stdin"
exit 0
`;

function readCalls(dir: string): ICliCall[] {
	const callDir = path.join(dir, 'calls');
	if (!fs.existsSync(callDir)) {
		return [];
	}
	const count = fs.readdirSync(callDir).filter(f => f.endsWith('.args')).length;
	const calls: ICliCall[] = [];
	for (let i = 0; i < count; i++) {
		calls.push({
			args: fs.readFileSync(path.join(callDir, `${i}.args`), 'utf8').split('\0').slice(0, -1),
			stdin: fs.readFileSync(path.join(callDir, `${i}.stdin`), 'utf8')
		});
	}
	return calls;
}

function runScript(script: string, args: string[], cwd: string, env: { [key: string]: string }): Promise<void> {
	return new Promise((resolve, reject) => {
		execFile('bash', [path.join(shellDir, script), ...args], { cwd, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
			if (error) {
				reject(new Error(`${script} failed: ${error.message}\n${stdout}\n${stderr}`));
			} else {
				resolve();
			}
		});
	});
}

suite('Password with a space reaches the SQL client as one logon argument', () => {
	let dir: string;
	let cli: string;

	setup(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-pwquote-'));
		cli = path.join(dir, 'fakecli.sh');
		fs.writeFileSync(cli, fakeCli, { mode: 0o755 });
	});
	teardown(() => { fs.rmSync(dir, { recursive: true, force: true }); });

	function deployEnv(): { [key: string]: string } {
		// like CompileTaskProvider: DBFLOW_DBPASS is the bare password,
		// trigger connections come from getConnection() => user/"pw"@tns
		return {
			DBFLOW_SQLCLI: cli,
			DBFLOW_DBTNS: 'tns',
			DBFLOW_DBUSER: 'user',
			DBFLOW_DBPASS: password,
			DBFLOW_FILE: path.join(dir, 'file.sql'),
			DBFLOW_WSPACE: 'file.sql',
			DBFLOW_MOVEYN: 'NO',
			DBFLOW_ENABLE_WARNINGS: '',
			DBFLOW_ADDITIONAL_OUTPUT: '',
			DBFLOW_TRIGGER_ONLY: 'NO',
			DBFLOW_CONN_RUNS: '',
			DBFLOW_FILE_RUNS: '',
			DBFLOW_CONN_CALLS: '',
			DBFLOW_METHOD_CALLS: '',
			DBFLOW_METHOD_TFILES: '',
			DBFLOW_COLOR_ON: 'false',
			DBFLOW_USE_SLOG: 'NO',
			DBFLOW_TARGET_APP_ID: '0',
			DBFLOW_TARGET_WORKSP: ''
		};
	}

	test('deploy.sh main compile', async () => {
		await runScript('deploy.sh', [], dir, deployEnv());
		const calls = readCalls(dir);
		assert.strictEqual(calls.length, 1);
		assert.deepStrictEqual(calls[0].args, ['-s', '-l', logon]);
	});

	test('deploy.sh custom trigger runs', async () => {
		const runFile = path.join(dir, 'run.sql');
		await runScript('deploy.sh', [], dir, {
			...deployEnv(),
			DBFLOW_TRIGGER_ONLY: 'YES',
			DBFLOW_CONN_RUNS: `${logon},${logon}`,
			DBFLOW_FILE_RUNS: `@${runFile},@${runFile} "p1"`
		});
		const calls = readCalls(dir);
		assert.strictEqual(calls.length, 2);
		calls.forEach(call => {
			assert.deepStrictEqual(call.args, ['-s', '-l', logon]);
			assert.ok(call.stdin.includes(`@${runFile}`), call.stdin);
		});
	});

	test('deploy.sh custom trigger calls', async () => {
		const targetFile = path.join(dir, 'target.sql');
		await runScript('deploy.sh', [], dir, {
			...deployEnv(),
			DBFLOW_TRIGGER_ONLY: 'YES',
			DBFLOW_CONN_CALLS: logon,
			DBFLOW_METHOD_CALLS: 'pck.get_script',
			DBFLOW_METHOD_TFILES: targetFile
		});
		const calls = readCalls(dir);
		// one call writes the method result to the target file, the second one runs it
		assert.strictEqual(calls.length, 2);
		calls.forEach(call => assert.deepStrictEqual(call.args, ['-s', '-l', logon]));
		assert.ok(calls[0].stdin.includes('pck.get_script'), calls[0].stdin);
		assert.ok(calls[1].stdin.includes(`@${targetFile}`), calls[1].stdin);
	});

	test('compile.sh (Compile Schemas)', async () => {
		// like CompileSchemasProvider: each password is wrapped in literal quotes before joining
		await runScript('compile.sh', ['user'], dir, {
			DBFLOW_SQLCLI: cli,
			DBFLOW_DBTNS: 'tns',
			DBFLOW_DBPASS: password,
			DBFLOW_DBPASSES: `"${password}"`,
			DBFLOW_COLOR_ON: 'false',
			DBFLOW_ENABLE_WARNINGS: '',
			DBFLOW_SQL_WARNING_STRING: 'NIX',
			DBFLOW_SQL_WARNING_EXCLUDE: '-1',
			DBFLOW_SQL_COMPILE_OPTION: 'false',
			DBFLOW_DB_FOLDER: 'db'
		});
		const calls = readCalls(dir);
		assert.strictEqual(calls.length, 1);
		assert.deepStrictEqual(calls[0].args, ['-s', '-l', logon]);
	});

	test('test.sh (utPLSQL, ANSI Console)', async () => {
		// like TestTaskProvider: each password is wrapped in literal quotes before joining
		await runScript('test.sh', ['user'], dir, {
			DBFLOW_SQLCLI: cli,
			DBFLOW_DBTNS: 'tns',
			DBFLOW_DBPASS: password,
			DBFLOW_DBPASSES: `"${password}"`,
			DBFLOW_FILE2TEST: '',
			DBFLOW_METHOD2TEST: '',
			DBFLOW_TARGET2COVER: '',
			DBFLOW_TESTOUTPUT: 'ANSI Console'
		});
		const calls = readCalls(dir);
		assert.strictEqual(calls.length, 1);
		assert.deepStrictEqual(calls[0].args, ['-s', '-l', logon]);
	});
});
