import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { fakesDir } from './paths';

// Level B: a stand-in for sqlplus / SQLcl that records argv and stdin and replays canned output.
// The scripts call "${DBFLOW_SQLCLI}" (or plain "sql"), so the fake is installed under both names
// in a bin folder that env() puts first on PATH. The snapshot keeps the real DBFLOW_SQLCLI value.

export type SqlClientScenario = 'success' | 'ora' | 'pls' | 'sp2';

// canned answer of the client: what it prints and how it exits
// ora: "whenever sqlerror exit sql.sqlcode" exits with ORA-00942 mod 256
// pls: compile errors don't raise, the client exits 0 and prints the problem lines
// sp2: SQL*Plus errors are not caught by "whenever sqlerror", the client exits 0
const scenarios: Record<SqlClientScenario, { output: string, exitCode: number }> = {
	success: { output: 'success.txt',   exitCode: 0 },
	ora:     { output: 'ora-error.txt', exitCode: 174 },
	pls:     { output: 'pls-error.txt', exitCode: 0 },
	sp2:     { output: 'sp2-error.txt', exitCode: 0 },
};

const fakeScript = path.join(fakesDir, 'sqlcli', 'fake-sqlcli.sh');

export interface ISqlClientCall {
	name: string;     // sqlplus or sql
	argv: string[];
	stdin: string;
	cwd: string;      // working directory of the call (physical path)
}

export interface IFakeSqlClient {
	binDir: string;
	logDir: string;
	// environment for the script run: PATH with the fake first, plus the replay settings
	env(scenario?: SqlClientScenario, perCall?: Record<number, SqlClientScenario>): Record<string, string>;
	cannedOutput(scenario: SqlClientScenario): string;
	calls(): ISqlClientCall[];
	dispose(): void;
}

export function createFakeSqlClient(): IFakeSqlClient {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-fake-sqlcli-'));
	const binDir = path.join(root, 'bin');
	const logDir = path.join(root, 'calls');
	fs.mkdirSync(binDir);
	fs.mkdirSync(logDir);

	for (const name of ['sqlplus', 'sql']) {
		const wrapper = path.join(binDir, name);
		fs.writeFileSync(wrapper, `#!/usr/bin/env bash\nFAKE_SQLCLI_NAME=${name} exec bash "${fakeScript}" "$@"\n`);
		fs.chmodSync(wrapper, 0o755);
	}

	const outputFile = (scenario: SqlClientScenario) => path.join(fakesDir, 'sqlcli', scenarios[scenario].output);

	return {
		binDir,
		logDir,
		env(scenario: SqlClientScenario = 'success', perCall: Record<number, SqlClientScenario> = {}) {
			const env: Record<string, string> = {
				PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}`,
				FAKE_SQLCLI_DIR: logDir,
				FAKE_SQLCLI_OUTPUT: outputFile(scenario),
				FAKE_SQLCLI_EXIT: String(scenarios[scenario].exitCode),
			};
			for (const [n, callScenario] of Object.entries(perCall)) {
				env[`FAKE_SQLCLI_OUTPUT_${n}`] = outputFile(callScenario);
				env[`FAKE_SQLCLI_EXIT_${n}`] = String(scenarios[callScenario].exitCode);
			}
			return env;
		},
		cannedOutput(scenario: SqlClientScenario) {
			return fs.readFileSync(outputFile(scenario), 'utf8');
		},
		calls() {
			const result: ISqlClientCall[] = [];
			for (let n = 1; fs.existsSync(path.join(logDir, `${n}.argv`)); n++) {
				const argv = fs.readFileSync(path.join(logDir, `${n}.argv`), 'utf8');
				result.push({
					name: fs.readFileSync(path.join(logDir, `${n}.name`), 'utf8'),
					argv: argv.length === 0 ? [] : argv.replace(/\0$/, '').split('\0'),
					stdin: fs.readFileSync(path.join(logDir, `${n}.stdin`), 'utf8'),
					cwd: fs.readFileSync(path.join(logDir, `${n}.cwd`), 'utf8').trim(),
				});
			}
			return result;
		},
		dispose() {
			fs.rmSync(root, { recursive: true, force: true });
		},
	};
}
