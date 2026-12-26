import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { encodedPasswordAssignmentValue, parseEnvFile, passwordFromEnvFile } from '../../../helper/EnvFile';
import { createFakeSqlClient, IFakeSqlClient } from '../../helpers/fakeSqlClient';

// Passwords in apply.env, written by dbFlux and read by dbFlow's bash (and the other way round),
// and the logon argument the SQL client gets for them.

const shellDir = path.resolve(__dirname, '../../../../dist/shell');

// every character the ticket names (@ / # , $ ! and a space), alone and together
const passwords = ['p@ss', 'p/ss', 'p#ss', 'p,ss', 'p$ss', 'p!ss', 'p ss', 'a@b/c#d,e$f!g h', '$HOME', '!bang', '#start', 'end '];

// dbFlow's lib.sh (develop, becomes 4.0.0)
const dbFlowFunctions = `
function encode_pwd() {
  printf '%s\\n' "$1" | base64 | tr -d '\\n'
}
`;

function bash(script: string, cwd: string, env: Record<string, string> = {}): string {
	return execFileSync('bash', ['-c', script], { cwd, env: { ...process.env, ...env }, encoding: 'utf8' });
}

suite('apply.env passwords between dbFlux and dbFlow', () => {
	let dir: string;

	setup(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-applyenv-')); });
	teardown(() => { fs.rmSync(dir, { recursive: true, force: true }); });

	test('written by dbFlux, byte-compatible with encode_pwd and decoded by dbFlow', () => {
		for (const password of passwords) {
			fs.writeFileSync(path.join(dir, 'apply.env'), `DB_APP_PWD=${encodedPasswordAssignmentValue(password)}\n`);
			const out = bash(`${dbFlowFunctions}
source ./apply.env
printf '%s\\0' "\${DB_APP_PWD}" "!$(encode_pwd "$PWD_IN")" "$(echo "\${DB_APP_PWD:1}" | base64 --decode)"`, dir, { PWD_IN: password });
			const [stored, encodedByDbFlow, decoded] = out.split('\0');
			assert.strictEqual(stored, encodedByDbFlow, `encoding of ${password}`);
			assert.strictEqual(decoded, password, `decoding of ${password}`);
		}
	});

	test('written by dbFlow (setup.sh write_password), read by dbFlux', () => {
		for (const password of passwords) {
			bash(`${dbFlowFunctions}
echo "DB_APP_PWD=\\"!$(encode_pwd "$PWD_IN")\\"" > apply.env`, dir, { PWD_IN: password });
			const envFile = parseEnvFile(fs.readFileSync(path.join(dir, 'apply.env'), 'utf8'), {});
			assert.strictEqual(passwordFromEnvFile(envFile, 'DB_APP_PWD'), password);
		}
	});

	test('plain values are read the way bash sources them', () => {
		const lines = [
			`A='a@b/c#d,e$f!g h'`,
			'B="a@b/c#d,e\\$f!g h"',
			'C="p # w" # comment',
			'D=a\\ b#c # comment',
			'E="${REF}/x"',
			'F=$REF',
			'export G="g"',
			'H=',
		];
		fs.writeFileSync(path.join(dir, 'apply.env'), lines.join('\n') + '\n');
		const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
		const out = bash(`source ./apply.env; printf '%s\\0' ${names.map(n => `"\${${n}}"`).join(' ')}`, dir, { REF: 'from env' });
		const fromBash = out.split('\0').slice(0, -1);
		const fromDbFlux = parseEnvFile(lines.join('\n'), { REF: 'from env' }).values;
		assert.deepStrictEqual(names.map(n => fromDbFlux[n]), fromBash);
	});
});

suite('passwords with special characters reach the SQL client as one logon argument', () => {
	let fake: IFakeSqlClient;
	let dir: string;

	setup(() => {
		fake = createFakeSqlClient();
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-logon-'));
	});
	teardown(() => {
		fake.dispose();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	function run(script: string, args: string[], env: Record<string, string>, locale: string): void {
		execFileSync('bash', [path.join(shellDir, script), ...args], {
			cwd: dir,
			env: { ...process.env, ...fake.env(), LC_ALL: locale, ...env },
			encoding: 'utf8'
		});
	}

	function deployEnv(password: string): Record<string, string> {
		return {
			DBFLOW_SQLCLI: 'sqlplus',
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

	for (const locale of ['C', 'en_US.UTF-8']) {
		test(`deploy.sh compile and custom trigger runs (LC_ALL=${locale})`, () => {
			for (const password of passwords) {
				const logon = `user/"${password}"@tns`;
				const runFile = path.join(dir, 'run.sql');
				// a missing file fails the task, compiled or run by a trigger
				fs.writeFileSync(path.join(dir, 'file.sql'), 'select 1 from dual;\n');
				fs.writeFileSync(runFile, 'select 1 from dual;\n');
				const before = fake.calls().length;
				run('deploy.sh', [], {
					...deployEnv(password),
					// like CompileTaskProvider.setCustomTriggerRuns: two runs joined by °
					DBFLOW_CONN_RUNS: `${logon}°${logon}`,
					DBFLOW_FILE_RUNS: `@${runFile}°@${runFile} "p1"`
				}, locale);
				const calls = fake.calls().slice(before);
				assert.strictEqual(calls.length, 3, password);
				calls.forEach(call => assert.deepStrictEqual(call.argv, ['-s', '-l', logon], password));
				assert.ok(calls[1].stdin.includes(`@${runFile}\n`), calls[1].stdin);
				assert.ok(calls[2].stdin.includes(`@${runFile} "p1"`), calls[2].stdin);
			}
		});
	}

	test('compile.sh (Compile Schemas)', () => {
		for (const password of passwords) {
			const before = fake.calls().length;
			run('compile.sh', ['user'], {
				DBFLOW_SQLCLI: 'sqlplus',
				DBFLOW_DBTNS: 'tns',
				DBFLOW_DBPASS: password,
				// like CompileSchemasProvider: each password wrapped in literal quotes, joined by °
				DBFLOW_DBPASSES: `"${password}"`,
				DBFLOW_COLOR_ON: 'false',
				DBFLOW_ENABLE_WARNINGS: '',
				DBFLOW_SQL_WARNING_STRING: 'NIX',
				DBFLOW_SQL_WARNING_EXCLUDE: '-1',
				DBFLOW_SQL_COMPILE_OPTION: 'false',
				DBFLOW_DB_FOLDER: 'db'
			}, 'en_US.UTF-8');
			const calls = fake.calls().slice(before);
			assert.strictEqual(calls.length, 1, password);
			assert.deepStrictEqual(calls[0].argv, ['-s', '-l', `user/"${password}"@tns`], password);
		}
	});
});
