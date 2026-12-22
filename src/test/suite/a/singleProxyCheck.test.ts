import * as assert from 'assert';

import { getSingleProxyCheckTarget, ISingleProxyCheckInput, ProxyGrantQuery, queryProxyGrantWithCli, SingleProxyCheck } from '../../../helper/SingleProxyCheck';

function createInput(overrides: Partial<ISingleProxyCheckInput> = {}): ISingleProxyCheckInput {
	return {
		projectMode: 'SINGLE',
		dbConnMode: 'SQLNET',
		dbAppUser: 'deploy_user',
		dbTns: 'localhost:1521/freepdb1',
		schemaFolder: 'myschema',
		...overrides,
	};
}

// stub for the DB query: records the looked up schemas and answers with the given result
function stubQuery(result: boolean | undefined, calls: string[] = []): ProxyGrantQuery {
	return async (_connection, schema) => {
		calls.push(schema);
		return result;
	};
}

suite('SINGLE leftover proxy check', () => {
	test('warns for a leftover proxy setup', async () => {
		const warnings: string[] = [];
		const calls: string[] = [];
		const check = new SingleProxyCheck(stubQuery(true, calls), (message) => warnings.push(message));

		const warned = await check.run(createInput(), 'sqlplus', 'secret');

		assert.strictEqual(warned, true);
		assert.deepStrictEqual(calls, ['MYSCHEMA']);
		assert.strictEqual(warnings.length, 1);
		assert.ok(warnings[0].includes("created in deploy_user, not in MYSCHEMA"), warnings[0]);
		assert.ok(warnings[0].includes('Set DB_APP_USER to the schema owner (MYSCHEMA)'), warnings[0]);
		assert.ok(warnings[0].includes('PROJECT_MODE=MULTI'), warnings[0]);
	});

	test('does not warn for a label folder (no proxy grant to a user of that name)', async () => {
		const warnings: string[] = [];
		const calls: string[] = [];
		const check = new SingleProxyCheck(stubQuery(false, calls), (message) => warnings.push(message));

		assert.strictEqual(await check.run(createInput({ schemaFolder: 'app' }), 'sqlplus', 'secret'), false);
		assert.deepStrictEqual(calls, ['APP']);
		assert.strictEqual(warnings.length, 0);
	});

	test('does not query when the folder matches DB_APP_USER case-insensitively', async () => {
		const calls: string[] = [];
		const check = new SingleProxyCheck(stubQuery(true, calls), () => undefined);

		assert.strictEqual(await check.run(createInput({ schemaFolder: 'DEPLOY_USER' }), 'sqlplus', 'secret'), false);
		assert.strictEqual(await check.run(createInput({ schemaFolder: '010_deploy_user' }), 'sqlplus', 'secret'), false);
		assert.deepStrictEqual(calls, []);
	});

	test('ignores a leading numeric segment of the folder', () => {
		assert.strictEqual(getSingleProxyCheckTarget(createInput({ schemaFolder: '010_myschema' }), new Set())?.schema, 'MYSCHEMA');
	});

	for (const projectMode of ['MULTI', 'FLEX']) {
		test(`does not check in ${projectMode} mode`, async () => {
			const calls: string[] = [];
			const warnings: string[] = [];
			const check = new SingleProxyCheck(stubQuery(true, calls), (message) => warnings.push(message));

			assert.strictEqual(await check.run(createInput({ projectMode }), 'sqlplus', 'secret'), false);
			assert.deepStrictEqual(calls, []);
			assert.strictEqual(warnings.length, 0);
		});
	}

	test('does not check in REST mode', async () => {
		const calls: string[] = [];
		const check = new SingleProxyCheck(stubQuery(true, calls), () => undefined);

		assert.strictEqual(await check.run(createInput({ dbConnMode: 'REST' }), 'sqlplus', 'secret'), false);
		assert.deepStrictEqual(calls, []);
	});

	test('does not check setup, hook or unsafe folder names', () => {
		for (const schemaFolder of ['_setup', '.setup', '.hooks', "my'schema", '', undefined]) {
			assert.strictEqual(getSingleProxyCheckTarget(createInput({ schemaFolder }), new Set()), undefined, String(schemaFolder));
		}
	});

	test('checks only once per session and config', async () => {
		const warnings: string[] = [];
		const calls: string[] = [];
		const check = new SingleProxyCheck(stubQuery(true, calls), (message) => warnings.push(message));

		await check.run(createInput(), 'sqlplus', 'secret');
		await check.run(createInput(), 'sqlplus', 'secret');
		await check.run(createInput({ schemaFolder: 'MySchema' }), 'sqlplus', 'secret');

		assert.deepStrictEqual(calls, ['MYSCHEMA']);
		assert.strictEqual(warnings.length, 1);

		// a changed config (other DB_APP_USER) checks again
		await check.run(createInput({ dbAppUser: 'other_user' }), 'sqlplus', 'secret');
		assert.deepStrictEqual(calls, ['MYSCHEMA', 'MYSCHEMA']);
		assert.strictEqual(warnings.length, 2);
	});

	test('silently skips the warning when the query fails and does not retry', async () => {
		const warnings: string[] = [];
		let calls = 0;
		const failingQuery: ProxyGrantQuery = async () => {
			calls++;
			throw new Error('ORA-12541: TNS:no listener');
		};
		const check = new SingleProxyCheck(failingQuery, (message) => warnings.push(message));

		assert.strictEqual(await check.run(createInput(), 'sqlplus', 'secret'), false);
		assert.strictEqual(await check.run(createInput(), 'sqlplus', 'secret'), false);
		assert.strictEqual(calls, 1);
		assert.strictEqual(warnings.length, 0);

		const unknownResult = new SingleProxyCheck(stubQuery(undefined), (message) => warnings.push(message));
		assert.strictEqual(await unknownResult.run(createInput(), 'sqlplus', 'secret'), false);
		assert.strictEqual(warnings.length, 0);
	});

	test('compile still runs: start returns at once while the check is pending', async () => {
		let resolveQuery: (value: boolean) => void = () => undefined;
		const pending = new Promise<boolean>((resolve) => { resolveQuery = resolve; });
		const warnings: string[] = [];
		const check = new SingleProxyCheck(() => pending, (message) => warnings.push(message));
		const steps: string[] = [];

		check.start(createInput(), 'sqlplus', 'secret');
		steps.push('compile');

		assert.deepStrictEqual(steps, ['compile']);
		assert.strictEqual(warnings.length, 0);

		// the warning follows once the query answers, without affecting the compile
		resolveQuery(true);
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.strictEqual(warnings.length, 1);
	});

	test('the default CLI query reports unknown when the CLI is missing', async () => {
		const result = await queryProxyGrantWithCli({ cli: 'dbflux-no-such-cli', user: 'deploy_user', password: 'secret', tns: 'localhost/x' }, 'MYSCHEMA');

		assert.strictEqual(result, undefined);
	});
});
