import * as assert from 'assert';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { loadEnvironmentSnapshot, PlaceholderValues, resolveSnapshotEnv } from '../../helpers/environmentSnapshot';
import { snapshotDir, testAssetsDir } from '../../helpers/paths';

// Level C replays the environment snapshots in bash (test/c/lib/replay.sh), levels A and B in
// TypeScript (environmentSnapshot.ts). Both must hand a script the same environment, or level C
// tests something other than what level A checked.

const replayLib = path.join(testAssetsDir, 'c', 'lib', 'replay.sh');

function bash(script: string, args: string[], env: Record<string, string> = {}): Promise<{ code: number, stdout: string, stderr: string }> {
	return new Promise(resolve => {
		execFile('bash', ['-c', script, 'test', ...args], { env: { ...process.env, ...env } }, (error, stdout, stderr) => {
			resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: stdout.toString(), stderr: stderr.toString() });
		});
	});
}

// every placeholder a snapshot may use, with values that would break naive quoting
const values: PlaceholderValues = {
	WORKSPACE: '/tmp/level c/project',
	TNS: 'db:1521/FREEPDB1',
	APP_PWD: 'pw with "quotes" & $dollar',
	ADMIN_PWD: "it's",
	APP_ID: '18001',
	REST_URL: 'http://ords:8080/ords/demo/dbflow/deploy',
	REST_TOKEN_URL: 'http://ords:8080/ords/demo/oauth/token',
	REST_BASIC_B64: 'Y2xpZW50OnNlY3JldA==',
	REST_CLIENT_TOKEN: 'client-token',
};

suite('Level B: the level C replay (test/c/lib/replay.sh) matches resolveSnapshotEnv', () => {
	let tmp: string;
	let valuesFile: string;

	setup(() => {
		tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-replay-'));
		valuesFile = path.join(tmp, 'values.json');
		fs.writeFileSync(valuesFile, JSON.stringify(values));
	});

	teardown(() => fs.rmSync(tmp, { recursive: true, force: true }));

	const snapshots = fs.readdirSync(snapshotDir).filter(file => file.endsWith('.json')).map(file => path.basename(file, '.json'));

	for (const name of snapshots) {
		test(`${name}: same environment and script`, async () => {
			const snapshot = loadEnvironmentSnapshot(name);
			const file = path.join(snapshotDir, `${name}.json`);

			const env = await bash('source "$1"; replay_env "$2" "$3"', [replayLib, file, valuesFile]);
			assert.strictEqual(env.code, 0, env.stderr);
			const entries = env.stdout.split('\0').filter(entry => entry !== '');
			const actual = Object.fromEntries(entries.map(entry => [entry.substring(0, entry.indexOf('=')), entry.substring(entry.indexOf('=') + 1)]));
			assert.deepStrictEqual(actual, resolveSnapshotEnv(snapshot, values));

			const script = await bash('source "$1"; replay_script "$2" "$3"', [replayLib, file, valuesFile]);
			assert.strictEqual(script.stdout.trim(), snapshot.script);
		});
	}

	test('fails naming the placeholder that has no value', async () => {
		fs.writeFileSync(valuesFile, JSON.stringify({ WORKSPACE: '/w' }));
		const result = await bash('source "$1"; replay_env "$2" "$3"', [replayLib, path.join(snapshotDir, 'compileFile.SQLNET.json'), valuesFile]);

		assert.notStrictEqual(result.code, 0);
		assert.match(result.stderr, /no value for placeholder \{\{(TNS|APP_PWD)\}\}/);
	});

	test('replay_snapshot runs the script with only the snapshot env, the overrides and the inherited keys', async () => {
		// a dbFlux tree whose dist/shell/deploy.sh prints its environment and working directory
		const shell = path.join(tmp, 'dbflux', 'dist', 'shell');
		fs.mkdirSync(shell, { recursive: true });
		fs.writeFileSync(path.join(shell, 'deploy.sh'), 'pwd; env -0 > "$PWD/env.out"\n');
		const project = path.join(tmp, 'project');
		fs.mkdirSync(project);

		const result = await bash('source "$1"; replay_snapshot "$2" "$3" "$4" DBFLOW_SQLCLI=sql', [replayLib, path.join(snapshotDir, 'compileFile.SQLNET.json'), valuesFile, project],
			{ REPLAY_DBFLUX_DIR: path.join(tmp, 'dbflux'), DBFLOW_LEAKED: 'from the caller', SOME_OTHER: 'x' });
		assert.strictEqual(result.code, 0, result.stderr);
		assert.strictEqual(fs.realpathSync(result.stdout.trim()), fs.realpathSync(project));

		const seen = Object.fromEntries(fs.readFileSync(path.join(project, 'env.out'), 'utf8').split('\0').filter(e => e !== '')
			.map(entry => [entry.substring(0, entry.indexOf('=')), entry.substring(entry.indexOf('=') + 1)]));
		const dbflow = Object.fromEntries(Object.entries(seen).filter(([key]) => key.startsWith('DBFLOW_')));
		const expected = { ...resolveSnapshotEnv(loadEnvironmentSnapshot('compileFile.SQLNET'), values), DBFLOW_SQLCLI: 'sql' };
		assert.deepStrictEqual(dbflow, expected);
		assert.strictEqual(seen.SOME_OTHER, undefined);
		assert.strictEqual(seen.PATH, process.env.PATH);
	});
});
