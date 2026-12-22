import * as assert from 'assert';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { IFakeResponse, startFakeRestCompile } from '../../helpers/fakeRestCompile';
import { shellDir } from '../../helpers/paths';

// moved from reviewFixes.test.ts: the shell parts of those fixes

function runRestPostJson(url: string) {
	return new Promise<{ code: number, stdout: string }>(resolve => {
		execFile('bash', ['-c',
			'source "$1/_lib.sh"; source "$1/_rest_lib.sh"; ensure_rest_access_token() { REST_ACCESS_TOKEN=token; }; ' +
			'REST_SQL_URL="$2"; REST_CONNECT_TIMEOUT=5; REST_COMPILE_MAX_TIME=10; rest_post_json compileschema; ' +
			'rc=$?; echo "rc=$rc errors=$REST_ERRORS_FOUND body=$REST_LAST_RESPONSE"; exit $rc',
			'test', shellDir, url], (error, stdout) => {
			resolve({ code: error ? (error as any).code ?? 1 : 0, stdout: stdout.toString() });
		});
	});
}

// fake rest_compile whose compileschema answers like a proxy page or a JSON body
async function postCompileSchema(answer: IFakeResponse) {
	const server = await startFakeRestCompile({ responses: { 'POST compileschema': answer } });
	try {
		return await runRestPostJson(server.sqlUrl);
	} finally {
		await server.close();
	}
}

suite('REST HTTP status handling', () => {
	test('rest_post_json fails on a non-JSON error page', async () => {
		const result = await postCompileSchema({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' });
		assert.notStrictEqual(result.code, 0);
		assert.match(result.stdout, /errors=1/);
	});

	test('rest_post_json keeps a JSON error body for the caller', async () => {
		const result = await postCompileSchema({ status: 400, contentType: 'application/json', body: '{"success":false}' });
		assert.strictEqual(result.code, 0);
		assert.match(result.stdout, /body=\{"success":false\}/);
	});

	test('rest_post_json succeeds on a 200 JSON response and strips the status line', async () => {
		const result = await postCompileSchema({ status: 200, contentType: 'application/json', body: '{"success":true}' });
		assert.strictEqual(result.code, 0);
		assert.match(result.stdout, /errors=0 body=\{"success":true\}$/m);
	});
});

suite('dbFlow ^NAME expansion order', () => {
	test('replaces the longer variable name first when one name is a prefix of another', async () => {
		const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-prefix-'));
		const sourcePath = path.join(tempDir, 'source.sql');
		const expandedPath = path.join(tempDir, 'expanded.sql');
		try {
			fs.writeFileSync(sourcePath, 'prompt ^APP_NAME ^APP;\n');
			await new Promise<void>((resolve, reject) => {
				execFile('bash', ['-c', 'source "$1/_lib.sh"; dbflow_expand_sql_file "$2" "$3"', 'test', shellDir, sourcePath, expandedPath],
					{ env: { ...process.env, DBFLOW_VAR_LIST: 'APP:APP_NAME', DBFLOW_VAR_APP: 'a', DBFLOW_VAR_APP_NAME: 'long' } },
					error => error ? reject(error) : resolve());
			});
			assert.strictEqual(fs.readFileSync(expandedPath, 'utf8'), 'prompt long a;\n');
		} finally {
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	});
});

suite('rest_compile.sh exit code', () => {
	test('exits non-zero when the SQL file cannot be run', done => {
		execFile('bash', [path.join(shellDir, 'rest_compile.sh')], {
			env: { ...process.env, DBFLOW_FILE: 'missing.sql', DBFLOW_WSPACE: path.join(os.tmpdir(), 'dbflux-missing.sql') }
		}, (error, stdout) => {
			assert.ok(error, 'script must not report success');
			assert.notStrictEqual((error as any).code, 0);
			assert.match(stdout.toString(), /does not exist/);
			done();
		});
	});
});
