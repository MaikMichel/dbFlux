import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { decodePassword, encodedPasswordAssignmentValue, encodePassword, parseEnvFile, passwordFromEnvFile } from '../../../helper/EnvFile';
import { getProjectInfosFromDBFlow } from '../../../provider/AbstractBashTaskProvider';

suite('apply.env is read like bash sources it', () => {
	const parse = (content: string, env: NodeJS.ProcessEnv = {}) => parseEnvFile(content, env).values;

	test('unquoted, single and double quoted values, export and indentation', () => {
		assert.deepStrictEqual(parse([
			'A=plain',
			"B='single quoted'",
			'C="double quoted"',
			'  export D=indented',
			'E=',
		].join('\n')), { A: 'plain', B: 'single quoted', C: 'double quoted', D: 'indented', E: '' });
	});

	test('a # inside quotes is part of the value, after a blank it starts a comment', () => {
		assert.deepStrictEqual(parse([
			'A="p#w # x"',
			"B='p#w # x'",
			'C=p#w # comment',
			'D="v"   # comment',
			'# E=commented',
		].join('\n')), { A: 'p#w # x', B: 'p#w # x', C: 'p#w', D: 'v' });
	});

	test('backslash escapes like bash', () => {
		assert.deepStrictEqual(parse([
			'A="a\\"b\\\\c\\$d\\x"',
			'B=a\\ b',
			"C='a\\b'",
		].join('\n')), { A: 'a"b\\c$d\\x', B: 'a b', C: 'a\\b' });
	});

	test('references are resolved from earlier assignments, then the environment', () => {
		const envFile = parseEnvFile([
			'BASE=/opt',
			'A=${BASE}/depot',
			'B="$FROM_ENV"',
			"C='${BASE}'",
			'D=${MISSING}',
			'E="cost $ 5"',
		].join('\n'), { FROM_ENV: 'env', BASE: 'ignored' });
		assert.deepStrictEqual(envFile.values, { BASE: '/opt', A: '/opt/depot', B: 'env', C: '${BASE}', D: '', E: 'cost $ 5' });
		assert.deepStrictEqual(envFile.references, { A: '${BASE}/depot', B: '"$FROM_ENV"', D: '${MISSING}' });
	});

	test('lines bash would not source as a plain assignment are skipped', () => {
		assert.deepStrictEqual(parse([
			'ARR=( a b )',
			'CMD=$(whoami)',
			'MULTI="start',
			'end"',
			'TWO=a b',
			'OK=yes',
		].join('\n')), { OK: 'yes' });
	});

	test('CRLF line endings', () => {
		assert.deepStrictEqual(parse('A="x"\r\nB=y\r\n'), { A: 'x', B: 'y' });
	});
});

suite('apply.env passwords like dbFlow 4.0.0', () => {
	const passwords = ['plain', 'p@ss/w#rd', 'a,b c', 'cost$5!', "it's", '-n', 'back\\slash', 'ünïcödé'];

	test('encoding matches encode_pwd: base64 of the value plus a newline', () => {
		assert.strictEqual(encodePassword('secret'), '!c2VjcmV0Cg==');
		assert.strictEqual(encodedPasswordAssignmentValue('secret'), '"!c2VjcmV0Cg=="');
	});

	test('written and read back through the parser', () => {
		for (const password of passwords) {
			const envFile = parseEnvFile(`DB_APP_PWD=${encodedPasswordAssignmentValue(password)}\n`, {});
			assert.strictEqual(passwordFromEnvFile(envFile, 'DB_APP_PWD'), password);
		}
	});

	test('decoding strips the newline encode_pwd appended, also values without one', () => {
		assert.strictEqual(decodePassword('!' + Buffer.from('secret\n').toString('base64')), 'secret');
		assert.strictEqual(decodePassword('!' + Buffer.from('secret').toString('base64')), 'secret');
		assert.strictEqual(decodePassword('plain'), 'plain');
	});

	test('a reference is resolved, then decoded when its value starts with an ! (like dbFlow)', () => {
		const envFile = parseEnvFile('DB_APP_PWD=${CI_SECRET}\nDB_ADMIN_PWD="${CI_PLAIN}"\n', { CI_SECRET: '!c2VjcmV0Cg==', CI_PLAIN: 'plain' });
		assert.strictEqual(passwordFromEnvFile(envFile, 'DB_APP_PWD'), 'secret');
		assert.strictEqual(passwordFromEnvFile(envFile, 'DB_ADMIN_PWD'), 'plain');
	});
});

suite('dbFlow project infos read passwords from apply.env', () => {
	const context = { workspaceState: { keys: () => [] }, secrets: { get: async () => undefined } } as any;
	let dir: string;

	setup(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-envfile-'));
		fs.writeFileSync(path.join(dir, 'build.env'), 'PROJECT=demo\nPROJECT_MODE=MULTI\nAPP_SCHEMA=demo_app\nLOGIC_SCHEMA=demo_logic\nDATA_SCHEMA=demo_data\n');
	});
	teardown(() => { fs.rmSync(dir, { recursive: true, force: true }); });

	test('encoded, quoted and referenced passwords', async () => {
		fs.writeFileSync(path.join(dir, 'apply.env'), [
			'DB_TNS=localhost:1521/freepdb1',
			'DB_APP_USER=demo_depl',
			`DB_APP_PWD=${encodedPasswordAssignmentValue('p@ss/w#rd, $!')}`,
			'DB_ADMIN_USER=sys',
			'DB_ADMIN_PWD="adm#in pwd" # the admin password',
			'dbFlux_DEMO_DATA_PWD=${PROJECT}_data',
		].join('\n'));

		const infos = await getProjectInfosFromDBFlow(context, dir);
		assert.strictEqual(infos.dbAppPwd, 'p@ss/w#rd, $!');
		assert.strictEqual(infos.dbAdminPwd, 'adm#in pwd');
		// build.env is sourced first, so apply.env may refer to its variables
		assert.strictEqual(infos.dbPasses.dbFlux_DEMO_DATA_PWD, 'demo_data');
	});
});
