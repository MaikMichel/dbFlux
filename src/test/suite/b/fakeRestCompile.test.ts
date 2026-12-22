import * as assert from 'assert';
import fetch from 'node-fetch';

import { IFakeRestCompile, IFakeRestCompileOptions, startFakeRestCompile } from '../../helpers/fakeRestCompile';

// The fake rest_compile answers like the Client contract says (api_level 4), so the level B cases can rely on it.
// These checks are the ones dbFlux's REST scripts will meet once #30 lands.
suite('Fake rest_compile follows the Client contract', () => {
	let server: IFakeRestCompile | undefined;

	teardown(async () => {
		await server?.close();
		server = undefined;
	});

	async function start(options: IFakeRestCompileOptions = {}) {
		server = await startFakeRestCompile(options);
		return server;
	}

	async function token(fake: IFakeRestCompile, basic = 'YTpi') {
		const response = await fetch(fake.tokenUrl, { method: 'POST', headers: { authorization: `Basic ${basic}` }, body: 'grant_type=client_credentials' });
		return { status: response.status, body: await response.json() as any };
	}

	async function call(fake: IFakeRestCompile, method: string, endpoint: string, headers: Record<string, string> = {}) {
		const response = await fetch(`${fake.sqlUrl}/${endpoint}`, {
			method, headers: { authorization: `Bearer ${fake.accessToken}`, ...headers }, body: method === 'POST' ? 'begin null; end;' : undefined,
		});
		const contentType = response.headers.get('content-type') ?? '';
		return { status: response.status, contentType, body: contentType.startsWith('application/json') ? await response.json() as any : await response.buffer() };
	}

	test('issues a token for the expected Basic credential only', async () => {
		const fake = await start({ basicB64: 'YTpi' });
		assert.strictEqual((await token(fake)).body.access_token, fake.accessToken);
		assert.strictEqual((await token(fake, 'd3Jvbmc=')).status, 401);
	});

	test('GET compile reports version and api_level, without api_level for old installations', async () => {
		const fake = await start();
		assert.deepStrictEqual((await call(fake, 'GET', 'compile')).body, { success: true, version: '4.0.0', api_level: 4 });

		await fake.close();
		const old = await start({ apiLevel: null, version: '1.0.0' });
		assert.deepStrictEqual((await call(old, 'GET', 'compile')).body, { success: true, version: '1.0.0' });
	});

	test('rejects a request without the Bearer token in OAuth mode', async () => {
		const fake = await start();
		const response = await fetch(`${fake.sqlUrl}/compile`);
		assert.strictEqual(response.status, 401);
	});

	test('rejects a missing or wrong client token with the contract body', async () => {
		const fake = await start({ clientToken: 'client-token' });
		const missing = await call(fake, 'POST', 'compile');
		assert.strictEqual(missing.status, 401);
		assert.deepStrictEqual([missing.body.success, missing.body.error, missing.body.status], [false, 'Unauthorized', 401]);
		assert.strictEqual((await call(fake, 'POST', 'compile', { 'x-dbflow-token': 'wrong' })).status, 401);
		assert.strictEqual((await call(fake, 'POST', 'compile', { 'x-dbflow-token': 'client-token' })).body.success, true);
	});

	test('token-only mode needs no Bearer token and has no token endpoint', async () => {
		const fake = await start({ oauth: false, clientToken: 'client-token' });
		const response = await fetch(`${fake.sqlUrl}/compile`, { method: 'GET', headers: { 'x-dbflow-token': 'client-token' } });
		assert.deepStrictEqual(await response.json(), { success: true, version: '4.0.0', api_level: 4 });
		assert.strictEqual((await token(fake)).status, 404);
	});

	test('answers exports with a ZIP and errors in compileschema options with 400', async () => {
		const fake = await start();
		const exported = await call(fake, 'POST', 'expapp', { 'app-id': '100' });
		assert.strictEqual(exported.contentType, 'application/zip');

		assert.strictEqual((await call(fake, 'POST', 'compileschema', { 'enable-warnings': 'ENABLE:ALL,DISABLE:(5050,6009)' })).body.success, true);
		const refused = await call(fake, 'POST', 'compileschema', { 'enable-warnings': "ALTER SESSION SET PLSQL_WARNINGS = 'ENABLE:ALL'" });
		assert.strictEqual(refused.status, 400);
		assert.strictEqual(refused.body.error, 'Bad Request');
	});

	test('refuses an impapp target that is not its own schema or workspace', async () => {
		const fake = await start({ schema: 'DEMO', workspace: 'DEMO_WS' });
		assert.strictEqual((await call(fake, 'POST', 'impapp', { 'target-schema': 'demo' })).status, 200);
		assert.strictEqual((await call(fake, 'POST', 'impapp', { 'target-workspace': 'OTHER' })).status, 400);
	});

	test('drops headers with underscores like a proxy in front of ORDS', async () => {
		const fake = await start({ dropUnderscoreHeaders: true });
		// an invalid warning setting is never seen, so the request succeeds
		const answer = await call(fake, 'POST', 'compileschema', { 'enable_warnings': 'not valid' });
		assert.strictEqual(answer.status, 200);
		// the client's headers are still recorded as sent
		assert.strictEqual(fake.requestsTo('POST compileschema')[0].headers['enable_warnings'], 'not valid');
	});
});
