import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { IEnvironmentSnapshot, loadEnvironmentSnapshot, runSnapshotScript } from '../../helpers/environmentSnapshot';
import { createFakeSqlClient, IFakeSqlClient } from '../../helpers/fakeSqlClient';
import { IFakeRestCompile, readZipEntries, startFakeRestCompile } from '../../helpers/fakeRestCompile';
import { levelBPlaceholders, levelBValues, packageSpecSource } from '../../helpers/fixtureProjects';
import { createScriptProject } from '../../helpers/testProject';

// Example cell, level B: the scripts run with the environment snapshots of level A (a/compileFile.snapshot.test.ts).

suite('Level B: Compile current File / SQLNET (deploy.sh, fake SQL client)', () => {
	const { tns } = levelBValues;
	let snapshot: IEnvironmentSnapshot;
	let project: string;
	let sqlcli: IFakeSqlClient;

	// loaded when the suite starts, so the update mode of level A has already rewritten it
	suiteSetup(() => { snapshot = loadEnvironmentSnapshot('compileFile.SQLNET'); });

	setup(() => {
		project = createScriptProject({ [snapshot.file!]: packageSpecSource });
		sqlcli = createFakeSqlClient();
	});

	teardown(() => {
		sqlcli.dispose();
		fs.rmSync(project, { recursive: true, force: true });
	});

	// a password with a space must arrive as one logon argument
	const run = (scenario: 'success' | 'ora' | 'pls' | 'sp2') => runSnapshotScript(snapshot,
		levelBPlaceholders(project),
		{ cwd: project, env: sqlcli.env(scenario) });

	test('connects once with one quoted logon argument and runs the file', async () => {
		const result = await run('success');

		const calls = sqlcli.calls();
		assert.strictEqual(calls.length, 1, result.stdout);
		assert.strictEqual(calls[0].name, snapshot.env.DBFLOW_SQLCLI);
		assert.deepStrictEqual(calls[0].argv, ['-s', '-l', `demo/"abc defg"@${tns}`]);
		assert.ok(calls[0].stdin.includes(`@"${path.join(project, snapshot.file!)}"`), calls[0].stdin);
		assert.ok(result.plain.includes(sqlcli.cannedOutput('success').trim()), result.plain);
		assert.doesNotMatch(result.plain, /Error when executing/);
	});

	test('passes the problem lines of a compile error through', async () => {
		const result = await run('pls');

		assert.ok(result.plain.includes(sqlcli.cannedOutput('pls').split('\n')[0]), result.plain);
	});

	test('reports a failing client run', async () => {
		const result = await run('ora');

		assert.match(result.plain, /ORA-00942/);
		assert.match(result.plain, /Error when executing/);
	});
});

suite('Level B: Compile current File / REST (rest_compile.sh, fake rest_compile)', () => {
	const basicB64 = Buffer.from('fake-client:fake-secret').toString('base64');
	let snapshot: IEnvironmentSnapshot;
	let project: string;
	let server: IFakeRestCompile | undefined;

	suiteSetup(() => { snapshot = loadEnvironmentSnapshot('compileFile.REST'); });

	setup(() => {
		project = createScriptProject({ [snapshot.file!]: packageSpecSource });
	});

	teardown(async () => {
		await server?.close();
		server = undefined;
		fs.rmSync(project, { recursive: true, force: true });
	});

	const run = (fake: IFakeRestCompile) => runSnapshotScript(snapshot,
		{ WORKSPACE: project, REST_URL: fake.sqlUrl, REST_TOKEN_URL: fake.tokenUrl, REST_BASIC_B64: basicB64 },
		{ cwd: project });

	// Asserts only what rest_compile.sh already does right. Contract gaps the fake can check once #30 lands:
	// - GET compile before the first other request, stop below api_level 4   -> startFakeRestCompile({ apiLevel: 3 })
	// - x-dbflow-token: <REST_CLIENT_TOKEN> on every request, token-only mode -> { clientToken: '...' }, { oauth: false }
	// - hyphen header names (file-name instead of file_name)                  -> { dropUnderscoreHeaders: true }
	// - credentials on curl's stdin (--config -), https only unless REST_ALLOW_HTTP
	test('gets a token with the Basic credential and posts the file as a ZIP with the Bearer token', async () => {
		server = await startFakeRestCompile({ basicB64 });
		const result = await run(server);

		assert.strictEqual(result.code, 0, result.stdout + result.stderr);
		assert.match(result.plain, /Successful/);

		const tokenRequests = server.requestsTo('POST token');
		assert.strictEqual(tokenRequests.length, 1);
		assert.strictEqual(tokenRequests[0].headers.authorization, `Basic ${basicB64}`);
		assert.strictEqual(tokenRequests[0].body.toString(), 'grant_type=client_credentials');

		const compileRequests = server.requestsTo('POST compile');
		assert.strictEqual(compileRequests.length, 1);
		assert.strictEqual(compileRequests[0].headers.authorization, `Bearer ${server.accessToken}`);
		assert.strictEqual(compileRequests[0].headers['content-type'], 'application/zip');
		assert.deepStrictEqual(readZipEntries(compileRequests[0].body), [{ name: snapshot.file, content: packageSpecSource }]);
	});

	test('renders the user_errors of a failed compile as problem lines', async () => {
		server = await startFakeRestCompile({ basicB64, responses: { 'POST compile': { fixture: 'post-compile-error.json' } } });
		const result = await run(server);

		assert.match(result.plain, /^ERROR PLS-00103 db\/demo\/sources\/packages\/demo_pkg\.pks:3:5 Encountered the symbol "END"/m);
		assert.doesNotMatch(result.plain, /Successful/);
	});

	test('fails when the token request is refused', async () => {
		server = await startFakeRestCompile({ basicB64: 'b3RoZXI6Y2xpZW50' });
		const result = await run(server);

		assert.notStrictEqual(result.code, 0);
		assert.strictEqual(server.requestsTo('POST compile').length, 0);
	});
});
