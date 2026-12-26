import * as assert from 'assert';
import { execFile, execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { IFakeResponse, IFakeRestCompile, startFakeRestCompile } from '../../helpers/fakeRestCompile';
import { testAssetsDir } from '../../helpers/paths';

// The requests of test/c/lib/rest_contract.sh against the fake rest_compile. Level C sends the same ones to
// the real rest_compile and ORDS (test/c/cells/restContract.sh), so the fake answers like them.

const contractLib = path.join(testAssetsDir, 'c', 'lib', 'rest_contract.sh');
const clientToken = 'client-token';
const basicB64 = Buffer.from('fake-client:fake-secret').toString('base64');

// the fake runs nothing, so a case whose answer depends on the payload or the schema names its fixture
const answers: Record<string, Record<string, IFakeResponse>> = {
	'compile-error': { 'POST compile': { fixture: 'post-compile-error.json' } },
	'compile-problems': { 'POST compile': { fixture: 'post-compile-problems.json' } },
	'compileschema-problems': { 'POST compileschema': { fixture: 'post-compileschema-problems.json' } },
	'expapp-unknown-app': { 'POST expapp': { fixture: 'export-error.json' } },
};

for (const auth of ['oauth', 'token']) {
	suite(`Level B: the fake rest_compile answers the level C contract requests (${auth})`, () => {
		let dir: string;
		let server: IFakeRestCompile | undefined;

		suiteSetup(() => {
			dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-contract-'));
			fs.writeFileSync(path.join(dir, 'app.sql'), 'prompt app\n');
		});
		suiteTeardown(() => fs.rmSync(dir, { recursive: true, force: true }));
		teardown(async () => {
			await server?.close();
			server = undefined;
		});

		function contract(call: string): Promise<{ code: number, output: string }> {
			const env = {
				...process.env, CONTRACT_AUTH: auth, CONTRACT_SQL_URL: server?.sqlUrl ?? '', CONTRACT_TOKEN_URL: server?.tokenUrl ?? '',
				CONTRACT_CLIENT_TOKEN: clientToken, CONTRACT_BASIC_B64: basicB64, CONTRACT_APP_ID: '18904',
				CONTRACT_APP_FILE: path.join(dir, 'app.sql'), CONTRACT_DIR: path.join(dir, 'answers'),
			};
			return new Promise(resolve => {
				execFile('bash', ['-c', `source "$1"; ${call}`, 'test', contractLib], { env }, (error, stdout, stderr) => {
					resolve({ code: error ? 1 : 0, output: stdout + stderr });
				});
			});
		}

		const ids = execFileSync('bash', ['-c', 'source "$1"; contract_cases "$2"', 'test', contractLib, auth], { encoding: 'utf8' }).trim().split('\n');
		for (const id of ids) {
			test(id, async () => {
				server = await startFakeRestCompile({ oauth: auth === 'oauth', clientToken, basicB64, dropUnderscoreHeaders: auth === 'token', responses: answers[id] });
				const result = await contract(`contract_case ${id}`);
				assert.strictEqual(result.code, 0, result.output);
			});
		}

		test('every fixture is compared, or named with the reason why it is not', async () => {
			const report = await contract(`contract_fixture_report ${auth}`);
			assert.strictEqual(report.code, 0, report.output);
		});
	});
}
