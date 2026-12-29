import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { IProjectInfos, decodeEnvValue, getProjectInfosFromDBFlow } from '../../../provider/AbstractBashTaskProvider';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { getPassword } from '../../../helper/utilities';
import { buildEnvKeys, mergeEnvFile } from '../../../ui/DBFlowConfigPanel';
import { getRestServerInfo } from '../../../helper/RestApiUtils';
import { IFakeRestCompile, startFakeRestCompile } from '../../helpers/fakeRestCompile';

suite('mergeEnvFile', () => {
	const rendered = ['PROJECT=demo', 'APP_OFFSET=0', 'TEAMS_WEBHOOK_URL=', '# VAR_LIST="LOG_PATH"', 'DEPOT_PATH=_depot', ''].join('\n');

	test('returns the rendered template when there is no existing file', () => {
		assert.strictEqual(mergeEnvFile(rendered, undefined, ['PROJECT', 'DEPOT_PATH'], ['APP_OFFSET']), rendered);
	});

	test('keeps existing values of preserved keys, also over a commented default', () => {
		const existing = 'APP_OFFSET=100\nTEAMS_WEBHOOK_URL=https://hook\nVAR_LIST="STAGE:LOG_PATH"\n';
		const merged = mergeEnvFile(rendered, existing, ['PROJECT', 'DEPOT_PATH'], ['APP_OFFSET', 'TEAMS_WEBHOOK_URL', 'VAR_LIST']);

		assert.match(merged, /^APP_OFFSET=100$/m);
		assert.match(merged, /^TEAMS_WEBHOOK_URL=https:\/\/hook$/m);
		assert.match(merged, /^VAR_LIST="STAGE:LOG_PATH"$/m);
		assert.doesNotMatch(merged, /# VAR_LIST/);
	});

	test('appends unknown keys but drops managed keys that are no longer rendered', () => {
		const existing = 'dbFlux_SCHEMA_PWD=secret\nREST_HEADER_X=x\nDB_TNS=old\nDEPOT_PATH=changed\n';
		const merged = mergeEnvFile(rendered, existing, ['PROJECT', 'DEPOT_PATH', 'DB_TNS'], []);

		assert.match(merged, /^dbFlux_SCHEMA_PWD=secret$/m);
		assert.match(merged, /^REST_HEADER_X=x$/m);
		assert.doesNotMatch(merged, /DB_TNS/);
		assert.match(merged, /^DEPOT_PATH=_depot$/m);
		assert.doesNotMatch(merged, /DEPOT_PATH=changed/);
	});

	test('appends a preserved key that the template does not render', () => {
		const merged = mergeEnvFile('PROJECT=demo\n', 'REST_PROXY=http://proxy\n', ['PROJECT'], ['REST_PROXY']);
		assert.match(merged, /^REST_PROXY=http:\/\/proxy$/m);
	});
});

suite('decodeEnvValue', () => {
	test('returns plain values unchanged', () => {
		assert.strictEqual(decodeEnvValue('plain'), 'plain');
	});

	test('decodes base64 values and strips all trailing newlines', () => {
		assert.strictEqual(decodeEnvValue('!' + Buffer.from('secret\n').toString('base64')), 'secret');
		assert.strictEqual(decodeEnvValue('!' + Buffer.from('secret\r\n\r\n').toString('base64')), 'secret');
	});

	test('keeps newlines inside the value', () => {
		assert.strictEqual(decodeEnvValue('!' + Buffer.from('a\nb').toString('base64')), 'a\nb');
	});
});

suite('getPassword in REST mode', () => {
	const context = { workspaceState: { get: () => 'dbFlux' } } as any;
	const restInfos = (dbAppPwd: string | undefined) => ({
		dbConnMode: 'REST', dbAppPwd, dbAdminUser: 'admin', dbPasses: undefined,
	}) as unknown as IProjectInfos;
	let savedPwd: string | undefined;

	setup(() => { savedPwd = CompileTaskStore.getInstance().appPwd; });
	teardown(() => { CompileTaskStore.getInstance().appPwd = savedPwd; });

	test('uses the stored credential', () => {
		CompileTaskStore.getInstance().appPwd = 'typed';
		assert.strictEqual(getPassword(restInfos('stored'), 'app', false, context), 'stored');
	});

	test('falls back to the API key entered at the prompt', () => {
		CompileTaskStore.getInstance().appPwd = 'typed';
		assert.strictEqual(getPassword(restInfos(undefined), 'app', false, context), 'typed');
	});
});

suite('REST token request', () => {
	let savedPwd: string | undefined;
	setup(() => { savedPwd = CompileTaskStore.getInstance().appPwd; });
	teardown(() => { CompileTaskStore.getInstance().appPwd = savedPwd; });

	const infos = (server: IFakeRestCompile, dbAppPwd: string | undefined) => ({
		dbConnMode: 'REST', dbAppPwd, restSqlUrl: server.sqlUrl, restOauthTokenUrl: server.tokenUrl,
		restUsesOauth: true, restClientToken: 'client-token', restAllowHttp: true,
	}) as unknown as IProjectInfos;

	// the Basic headers of the token requests the fake rest_compile received
	const tokenAuth = (server: IFakeRestCompile) => server.requestsTo('POST token').map(r => String(r.headers.authorization));

	test('sends the stored credential', async () => {
		const server = await startFakeRestCompile({ apiLevel: 1, version: '1.1.0' });
		try {
			CompileTaskStore.getInstance().appPwd = 'typed';
			await getRestServerInfo(infos(server, 'stored'));
			assert.deepStrictEqual(tokenAuth(server), ['Basic stored']);
		} finally { await server.close(); }
	});

	test('sends the API key entered at the prompt when nothing is stored', async () => {
		const server = await startFakeRestCompile({ apiLevel: 1, version: '1.1.0' });
		try {
			CompileTaskStore.getInstance().appPwd = 'typed';
			const info = await getRestServerInfo(infos(server, undefined));
			assert.deepStrictEqual(tokenAuth(server), ['Basic typed']);
			assert.strictEqual(info.apiLevel, 1);
		} finally { await server.close(); }
	});

	test('fails without a request when no API key is available', async () => {
		const server = await startFakeRestCompile({ apiLevel: 1, version: '1.1.0' });
		try {
			CompileTaskStore.getInstance().appPwd = undefined;
			await assert.rejects(getRestServerInfo(infos(server, undefined)), /No API key available/);
			assert.deepStrictEqual(server.requests, []);
		} finally { await server.close(); }
	});
});

suite('build.env key ownership', () => {
	test('keeps a hand-maintained WORKSPACE for FLEX projects', () => {
		const { managed, preserved } = buildEnvKeys('FLEX', { WORKSPACE: 'myws' });
		assert.ok(preserved.includes('WORKSPACE'));
		assert.ok(!managed.includes('WORKSPACE'));
		const merged = mergeEnvFile('PROJECT=demo\n', 'PROJECT=demo\nWORKSPACE=myws\n', managed, preserved);
		assert.match(merged, /^WORKSPACE=myws$/m);
	});

	test('manages WORKSPACE only when the file has none', () => {
		for (const mode of ['SINGLE', 'MULTI']) {
			assert.ok(buildEnvKeys(mode, {}).managed.includes('WORKSPACE'));
			assert.ok(buildEnvKeys(mode, { WORKSPACE: 'myws' }).preserved.includes('WORKSPACE'));
		}
	});
});

suite('dbFlow project infos without apply.env', () => {
	const context = { workspaceState: { keys: () => [] }, secrets: { get: async () => undefined } } as any;
	let dir: string;

	setup(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-projinfos-'));
		fs.writeFileSync(path.join(dir, 'build.env'), 'PROJECT=demo\nPROJECT_MODE=SINGLE\nAPP_SCHEMA=demo\n');
	});
	teardown(() => { fs.rmSync(dir, { recursive: true, force: true }); });

	test('defaults to SQLNET and flags the missing connection as invalid', async () => {
		const infos = await getProjectInfosFromDBFlow(context, dir);
		assert.strictEqual(infos.dbConnMode, 'SQLNET');
		assert.strictEqual(infos.isValid, false);
	});

	test('is valid once apply.env provides user and TNS', async () => {
		fs.writeFileSync(path.join(dir, 'apply.env'), 'DB_APP_USER=demo\nDB_TNS=localhost:1521/xepdb1\n');
		const infos = await getProjectInfosFromDBFlow(context, dir);
		assert.strictEqual(infos.dbConnMode, 'SQLNET');
		assert.strictEqual(infos.isValid, true);
	});
});
