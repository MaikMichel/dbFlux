import * as assert from 'assert';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { shellDir } from '../../helpers/paths';

// moved from reviewFixes.test.ts: the shell parts of those fixes. The answers of rest_compile: restScripts.test.ts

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
