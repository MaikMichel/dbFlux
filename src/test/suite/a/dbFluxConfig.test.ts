import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { removeDBFluxConfig } from '../../../helper/ConfigurationManager';
import { DBFluxConfigPanel } from '../../../ui/DBFluxConfigPanel';
import { CommandDriver } from '../../helpers/commandDriver';
import { FakeWebviews, IFakeWebviewPanel } from '../../helpers/fakeWebview';
import { assertSetupSnapshot } from '../../helpers/environmentSnapshot';
import { startFakeRestCompile } from '../../helpers/fakeRestCompile';
import { dbFluxRestSecrets, dbFluxRestState, fixtureProjects, levelAValues } from '../../helpers/fixtureProjects';
import { clearTestWorkspace, fakeContext, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// Level A of Initialize / Configure Project structure (dbFlux), Show config of a dbFlux project
// (all three open DBFluxConfigPanel) and Remove dbFlux configuration. The page is a fake webview:
// the tests read the rendered html and send the messages its save button posts.

const mask = '••••••••';

suite('Level A: dbFlux configuration panel', function () {
	this.timeout(10000);

	let webviews: FakeWebviews;
	let driver: CommandDriver;
	let answers: Record<string, string>;

	setup(() => {
		clearTestWorkspace();
		answers = {};
		webviews = new FakeWebviews();
		driver = new CommandDriver(fakeContext(), {
			// only a button the message has can be pressed
			messageAnswer: (message, items) => Object.entries(answers).find(([start, answer]) => message.startsWith(start) && items.includes(answer))?.[1],
			skipCommands: ['dbFlux.reloadExtension', 'workbench.action.reloadWindow'],
		});
	});

	teardown(() => {
		webviews.dispose();
		driver.dispose();
		clearTestWorkspace();
	});

	const multi = fixtureProjects.MULTI;
	const secretKey = (key: string) => `${testWorkspaceRoot()}|${key}`;

	async function openPanel(state: Record<string, unknown> = {}, secrets: Record<string, string> = {}) {
		const context = fakeContext(state, secrets);
		DBFluxConfigPanel.createOrShow(context);
		const panel: IFakeWebviewPanel = webviews.single();
		await panel.waitForHtml();
		return { context, panel, secrets };
	}

	const sqlnetMulti = {
		command: 'save', connMode: 'SQLNET', projectName: 'Demo_Multi', projectMode: 'MULTI',
		dbTns: levelAValues.tns, dbAppUser: multi.appUser, dbAppPwd: levelAValues.appPwd, dbAdminUser: 'sys', workspace: multi.workspace,
		appSchema: multi.schemas.app, dataSchema: multi.schemas.data, logicSchema: multi.schemas.logic,
	};

	test('Configure shows the stored configuration, the app password only masked', async () => {
		const { panel } = await openPanel(multi.dbFluxState, { [secretKey('dbFlux_DB_APP_PWD')]: levelAValues.appPwd });
		const html = panel.html();

		assert.strictEqual(panel.title, 'dbFlux Configuration');
		for (const value of [multi.project, levelAValues.tns, multi.appUser, multi.schemas.app, multi.schemas.data!, multi.schemas.logic!]) {
			assert.ok(html.includes(`value="${value}"`), value);
		}
		assert.ok(html.includes(`id="dbAppPwd" value="${mask}"`));
		assert.ok(!html.includes(levelAValues.appPwd), 'the password itself never reaches the page');
		assert.match(html, /<option value="MULTI"\s+selected>/);
	});

	suite('Suggested project mode of a folder that is not configured yet (#117)', () => {
		const suggested = (html: string) => ({
			mode: html.match(/<option value="(SINGLE|MULTI|FLEX)"\s+selected>/)?.[1],
			appSchema: html.match(/id="appSchema" value="([^"]*)"/)?.[1],
		});

		for (const [folder, schema] of [['hr', 'hr'], ['010_hr', 'hr']]) {
			test(`one schema folder (${folder}): SINGLE with ${schema} as App Schema`, async () => {
				writeProjectFiles(testWorkspaceRoot(), { [`db/${folder}/tables/emp.sql`]: '', 'db/_setup/install.sql': '' });
				const { panel } = await openPanel();

				assert.deepStrictEqual(suggested(panel.html()), { mode: 'SINGLE', appSchema: schema });
			});
		}

		test('two schema folders: FLEX, no App Schema', async () => {
			writeProjectFiles(testWorkspaceRoot(), { 'db/hr/tables/emp.sql': '', 'db/sales/tables/orders.sql': '' });
			const { panel } = await openPanel();

			assert.deepStrictEqual(suggested(panel.html()), { mode: 'FLEX', appSchema: '' });
		});

		test('a configured project without a stored mode keeps the detected one', async () => {
			writeProjectFiles(testWorkspaceRoot(), { 'db/hr/tables/emp.sql': '' });
			const { panel } = await openPanel({ dbFlux_mode: 'dbFlux', dbFlux_DB_APP_USER: 'depl' });

			assert.deepStrictEqual(suggested(panel.html()), { mode: 'FLEX', appSchema: '' });
		});
	});

	test('a second Initialize / Show config reveals the open panel', async () => {
		const { context } = await openPanel();
		DBFluxConfigPanel.createOrShow(context);

		assert.strictEqual(webviews.panels.length, 1);
		assert.strictEqual(webviews.single().reveals, 1);
	});

	test('Initialize (SQLNET, MULTI) stores the configuration, the password as secret, and creates the folders on request', async () => {
		answers['dbFlux: The project folder structure does not exist yet'] = 'Create folders';
		const { context, panel, secrets } = await openPanel();
		await panel.send(sqlnetMulti);

		const state = (key: string) => context.workspaceState.get(key);
		assert.deepStrictEqual(
			['mode', 'CONN_MODE', 'PROJECT', 'PROJECT_MODE', 'DB_TNS', 'DB_APP_USER', 'DB_ADMIN_USER', 'WORKSPACE', 'APP_SCHEMA', 'DATA_SCHEMA', 'LOGIC_SCHEMA'].map(k => state(`dbFlux_${k}`)),
			['dbFlux', 'SQLNET', 'demo_multi', 'MULTI', levelAValues.tns, multi.appUser, 'sys', multi.workspace, multi.schemas.app, multi.schemas.data, multi.schemas.logic]);
		assert.strictEqual(state('dbFlux_DB_APP_PWD'), undefined, 'the password is no workspaceState value');
		assert.deepStrictEqual(secrets, { [secretKey('dbFlux_DB_APP_PWD')]: levelAValues.appPwd });

		const db = fs.readdirSync(path.join(testWorkspaceRoot(), 'db')).sort();
		assert.deepStrictEqual(db, ['.hooks', '_setup', ...multi.schemaFolders.slice().sort()]);
		assert.deepStrictEqual(driver.run.infos, [
			'dbFlux: The project folder structure does not exist yet. Create it now?',
			`dbFlux: Folder structure for 'demo_multi' created.`,
			// outside a project there are no active project infos to apply the configuration to
			'dbFlux: Configuration saved.',
		]);
		assert.deepStrictEqual(driver.run.commands, [], 'no reload unless the user asks for it');
	});

	suite('Setup scripts', () => {
		const question = 'dbFlux: The project folder structure does not exist yet';
		const withScripts = 'Create folders and setup scripts';
		// level C runs the recorded scripts: the names must not be those of a fixture project
		const probe = {
			command: 'save', connMode: 'SQLNET', projectName: 'dbflux_probe', dbTns: levelAValues.tns, dbAdminUser: 'sys', workspace: 'dbflux_probe',
			dbAppPwd: `Pr0be&<^'1`, appSchema: 'dbflux_probe_app', dataSchema: 'dbflux_probe_data', logicSchema: 'dbflux_probe_logic',
		};
		const probes = {
			MULTI:  { ...probe, projectMode: 'MULTI', dbAppUser: 'dbflux_probe_depl' },
			SINGLE: { ...probe, projectMode: 'SINGLE', dbAppUser: 'dbflux_probe', appSchema: 'dbflux_probe' },
		};
		const file = (name: string) => path.join(testWorkspaceRoot(), name);
		const offered = () => driver.run.infos.find(m => m.startsWith(question)) ?? '';

		for (const mode of ['MULTI', 'SINGLE'] as const) {
			test(`${mode}: writes the scripts for users and workspace and install.sql; git ignores the one with the password`, async () => {
				answers[question] = withScripts;
				const { panel } = await openPanel();
				await panel.send(probes[mode]);

				assertSetupSnapshot(mode, file('db/_setup'));
				const withPassword = `db/_setup/users/${mode === 'SINGLE' ? '01_create_dbflux_probe' : '00_create_dbflux_probe_depl'}.sql`;
				assert.ok(fs.readFileSync(file(withPassword), 'utf8').includes(`identified by "${probe.dbAppPwd}"`), 'the password is written as entered');
				assert.ok(fs.readFileSync(file('.gitignore'), 'utf8').split(/\r?\n/).includes(withPassword));
				assert.match(driver.run.warnings.join(), /drops existing users/);
				for (const [, include] of fs.readFileSync(file('db/_setup/install.sql'), 'utf8').matchAll(/^@([^@].*)$/gm)) {
					assert.ok(fs.existsSync(file(include)), include);
				}
			});
		}

		test('FLEX: only the proxy user, the schemas follow with Add Schema', async () => {
			answers[question] = withScripts;
			const { panel } = await openPanel();
			await panel.send({ ...probes.MULTI, projectMode: 'FLEX' });

			assert.strictEqual(fs.readFileSync(file('db/_setup/install.sql'), 'utf8'), '@db/_setup/users/00_create_dbflux_probe_depl.sql\n');
			assert.deepStrictEqual(fs.readdirSync(file('db/_setup/workspaces')), []);
		});

		for (const [what, dbAppPwd] of [['masked', mask], ['empty', '']]) {
			test(`the password field left ${what}: the script gets the stored password`, async () => {
				answers[question] = withScripts;
				const { panel } = await openPanel({}, { [secretKey('dbFlux_DB_APP_PWD')]: 'stored-pwd' });
				await panel.send({ ...probes.SINGLE, dbAppPwd });

				assert.ok(fs.readFileSync(file('db/_setup/users/01_create_dbflux_probe.sql'), 'utf8').includes('identified by "stored-pwd"'));
			});
		}

		test('"Create folders" writes no script', async () => {
			answers[question] = 'Create folders';
			const { panel } = await openPanel();
			await panel.send(probes.MULTI);

			assert.deepStrictEqual(fs.readdirSync(file('db/_setup')).sort(), ['users', 'workspaces']);
			assert.deepStrictEqual([fs.readdirSync(file('db/_setup/users')), fs.existsSync(file('.gitignore'))], [[], false]);
		});

		for (const [what, change, reason] of [
			['without a password', { dbAppPwd: '' }, /app user and its password are needed/],
			['with a name that is no plain identifier', { dataSchema: 'x cascade; drop user y' }, /not allowed/],
			['with a workspace name that leaves the folder', { workspace: '../../x' }, /not allowed/],
			['when the app user is one of the schemas', { dbAppUser: 'DBFLUX_PROBE_APP' }, /different names/],
		] as const) {
			test(`${what} no scripts are offered, and the question says why`, async () => {
				answers[question] = withScripts;
				const { panel } = await openPanel();
				await panel.send({ ...probes.MULTI, ...change });

				assert.match(offered(), reason);
				assert.ok(!fs.existsSync(file('db/_setup/install.sql')));
			});
		}
	});

	test('Configure with the masked password keeps the stored secret and does not touch the folders', async () => {
		writeProjectFiles(testWorkspaceRoot(), { 'db/demo_multi_app/.gitkeep': '' });
		answers['dbFlux: Configuration saved'] = 'Reload Window';
		const { panel, secrets } = await openPanel(multi.dbFluxState, { [secretKey('dbFlux_DB_APP_PWD')]: levelAValues.appPwd });
		await panel.send({ ...sqlnetMulti, dbAppPwd: mask });

		assert.deepStrictEqual(secrets, { [secretKey('dbFlux_DB_APP_PWD')]: levelAValues.appPwd });
		assert.deepStrictEqual(fs.readdirSync(path.join(testWorkspaceRoot(), 'db')), ['demo_multi_app']);
		assert.ok(!driver.run.infos.some(m => m.includes('folder structure')), JSON.stringify(driver.run.infos));
		assert.deepStrictEqual(driver.run.commands, ['workbench.action.reloadWindow']);
	});

	test('Initialize (REST) forces SINGLE and stores the OAuth client as secret', async () => {
		const { context, panel, secrets } = await openPanel();
		await panel.send({
			command: 'save', connMode: 'REST', projectName: 'demo', restSqlUrl: levelAValues.restUrl, restOauthTokenUrl: levelAValues.restTokenUrl,
			restWorkspace: 'DEMO', restAppSchema: 'DEMO', restOauthBasicB64: levelAValues.restBasicB64, restAppIdMap: '100:200', projectMode: 'MULTI',
		});

		const state = (key: string) => context.workspaceState.get(`dbFlux_${key}`);
		assert.deepStrictEqual(
			['CONN_MODE', 'PROJECT_MODE', 'REST_SQL_URL', 'REST_OAUTH_TOKEN_URL', 'REST_WORKSPACE', 'REST_APP_SCHEMA', 'REST_APP_ID_MAP', 'DB_TNS'].map(state),
			['REST', 'SINGLE', levelAValues.restUrl, levelAValues.restTokenUrl, 'DEMO', 'DEMO', '100:200', undefined]);
		assert.deepStrictEqual(secrets, { [secretKey('dbFlux_REST_OAUTH_BASIC_B64')]: levelAValues.restBasicB64 });
	});

	suite('REST settings (#30)', () => {
		// what the page of the REST fixture project sends when nothing is changed
		const unchanged = {
			command: 'save', connMode: 'REST', projectName: 'demo', restSqlUrl: levelAValues.restUrl, restOauthTokenUrl: levelAValues.restTokenUrl,
			restWorkspace: 'DEMO', restAppSchema: 'DEMO', restOauthBasicB64: mask, restAppIdMap: '',
			restUsesOauth: true, restClientToken: mask, restAllowHttp: false, restProxy: '',
		};
		const storedProxy = 'http://user:proxy-secret@proxy.example:3128';
		const stored = (context: { workspaceState: { get(key: string): unknown } }) => ['USES_OAUTH', 'ALLOW_HTTP', 'PROXY'].map(k => context.workspaceState.get(`dbFlux_REST_${k}`));

		test('a project without the new settings shows OAuth checked, http unchecked and no client token', async () => {
			const { panel } = await openPanel(dbFluxRestState);
			const html = panel.html();

			assert.match(html, /id="restUsesOauth"[^>]*checked/);
			assert.doesNotMatch(html, /id="restAllowHttp"[^>]*checked/);
			assert.ok(html.includes('id="restClientToken" value=""') && html.includes('id="restProxy" value=""'));
		});

		test('Save stores the mode, the http permission and the proxy, the client token only as secret', async () => {
			const { context, panel, secrets } = await openPanel();
			await panel.send({ ...unchanged, restUsesOauth: false, restOauthBasicB64: '', restOauthTokenUrl: '', restClientToken: ' new-token ', restAllowHttp: true, restProxy: storedProxy });

			assert.deepStrictEqual(stored(context), ['FALSE', 'TRUE', storedProxy]);
			assert.deepStrictEqual(secrets, { [secretKey('dbFlux_REST_CLIENT_TOKEN')]: 'new-token' });
			assert.ok(!context.workspaceState.keys().some(k => context.workspaceState.get(k) === 'new-token'));
		});

		test('the secrets are only shown masked, and Save keeps them', async () => {
			const state = { ...dbFluxRestState, dbFlux_REST_USES_OAUTH: 'TRUE', dbFlux_REST_ALLOW_HTTP: 'TRUE', dbFlux_REST_PROXY: storedProxy };
			const { context, panel, secrets } = await openPanel(state, dbFluxRestSecrets(testWorkspaceRoot()));
			const html = panel.html();
			assert.ok(html.includes(`id="restClientToken" value="${mask}"`));
			assert.ok(html.includes(`id="restProxy" value="http://user:${mask}@proxy.example:3128"`));
			for (const secret of [levelAValues.restClientToken, levelAValues.restBasicB64, 'proxy-secret']) {
				assert.ok(!html.includes(secret), secret);
			}

			await panel.send({ ...unchanged, restAllowHttp: true, restProxy: `http://user:${mask}@proxy.example:3128` });
			assert.deepStrictEqual(stored(context), ['TRUE', 'TRUE', storedProxy]);
			assert.deepStrictEqual(secrets, dbFluxRestSecrets(testWorkspaceRoot()));

			await panel.send({ ...unchanged, restClientToken: '' });
			assert.deepStrictEqual(stored(context), ['TRUE', 'FALSE', '']);
			assert.deepStrictEqual(secrets, dbFluxRestSecrets(testWorkspaceRoot()));
		});

		test('Test Connection uses the values of the page and reports no secret', async () => {
			const server = await startFakeRestCompile({ basicB64: levelAValues.restBasicB64 });
			try {
				const { panel } = await openPanel(dbFluxRestState, dbFluxRestSecrets(testWorkspaceRoot()));
				await panel.send({ ...unchanged, command: 'testConnection', restSqlUrl: server.sqlUrl, restOauthTokenUrl: server.tokenUrl, restAllowHttp: true });

				const [result] = panel.posted as { type: string, success: boolean, message: string }[];
				assert.deepStrictEqual([result.type, result.success], ['connectionResult', true], result.message);
				assert.ok(!result.message.includes(levelAValues.restClientToken));
			} finally {
				await server.close();
			}
		});

		test('Test Connection uses the URLs of the page, as Save does: an emptied URL is not replaced by the stored one', async () => {
			const server = await startFakeRestCompile({ basicB64: levelAValues.restBasicB64 });
			try {
				const { panel } = await openPanel({ ...dbFluxRestState, dbFlux_REST_SQL_URL: server.sqlUrl, dbFlux_REST_OAUTH_TOKEN_URL: server.tokenUrl }, dbFluxRestSecrets(testWorkspaceRoot()));
				await panel.send({ ...unchanged, command: 'testConnection', restSqlUrl: server.sqlUrl, restOauthTokenUrl: '', restAllowHttp: true });
				await panel.send({ ...unchanged, command: 'testConnection', restSqlUrl: '', restOauthTokenUrl: server.tokenUrl, restAllowHttp: true });

				assert.deepStrictEqual((panel.posted as { success: boolean, message: string }[]).map(r => [r.success, r.message]), [
					[false, 'REST API check failed: REST_OAUTH_TOKEN_URL is missing'],
					[false, 'REST API check failed: REST_SQL_URL is missing'],
				]);
			} finally {
				await server.close();
			}
		});

		test('Test Connection against an api_level 3 server fails with the upgrade message', async () => {
			const server = await startFakeRestCompile({ apiLevel: 3 });
			try {
				const { panel } = await openPanel(dbFluxRestState, dbFluxRestSecrets(testWorkspaceRoot()));
				await panel.send({ ...unchanged, command: 'testConnection', restSqlUrl: server.sqlUrl, restOauthTokenUrl: server.tokenUrl, restAllowHttp: true });

				const [result] = panel.posted as { success: boolean, message: string }[];
				assert.strictEqual(result.success, false);
				assert.match(result.message, /needs api_level 4 or higher/);
			} finally {
				await server.close();
			}
		});
	});

	suite('Remove dbFlux configuration', () => {
		// the SINGLE fixture project (REST is always SINGLE) with the REST settings
		const restState = {
			...fixtureProjects.SINGLE.dbFluxState, dbFlux_CONN_MODE: 'REST',
			dbFlux_REST_SQL_URL: levelAValues.restUrl, dbFlux_REST_OAUTH_TOKEN_URL: levelAValues.restTokenUrl,
			dbFlux_REST_WORKSPACE: 'DEMO', dbFlux_REST_APP_SCHEMA: 'DEMO', dbFlux_REST_APP_ID_MAP: '100:200',
			dbFlux_REST_USES_OAUTH: 'TRUE', dbFlux_REST_ALLOW_HTTP: 'FALSE', dbFlux_REST_PROXY: '',
		};

		async function remove(state: Record<string, unknown>, secrets: Record<string, string>) {
			const context = fakeContext(state, secrets);
			removeDBFluxConfig(context);
			await waitUntil(() => driver.run.infos.length > 0, () => 'no question asked');
			// the answer is handled after the question resolves
			await new Promise(resolve => setTimeout(resolve, 50));
			return context;
		}

		test('"No" keeps the configuration', async () => {
			answers['Do you realy want to remove'] = 'No';
			const secrets = { [secretKey('dbFlux_DB_APP_PWD')]: levelAValues.appPwd };
			const context = await remove(multi.dbFluxState, secrets);

			assert.strictEqual(context.workspaceState.get('dbFlux_mode'), 'dbFlux');
			assert.deepStrictEqual(Object.keys(secrets), [secretKey('dbFlux_DB_APP_PWD')]);
			assert.deepStrictEqual(driver.run.commands, []);
		});

		test('"Yes" removes every key and secret of a SQLNET project, schema passwords included, and reloads dbFlux', async () => {
			answers['Do you realy want to remove'] = 'Yes';
			const secrets = {
				[secretKey('dbFlux_DB_APP_PWD')]: levelAValues.appPwd,
				[secretKey('dbFlux_demo_multi_data_PWD')]: 'data pwd',
			};
			const context = await remove({ ...multi.dbFluxState, dbFlux_demo_multi_data_PWD: 'secret' }, secrets);
			await waitUntil(() => driver.run.commands.length > 0, () => 'no reload');

			const left = context.workspaceState.keys().filter(k => context.workspaceState.get(k) !== undefined);
			assert.deepStrictEqual(left, []);
			assert.deepStrictEqual(secrets, {});
			assert.deepStrictEqual(driver.run.commands, ['dbFlux.reloadExtension']);
		});

		test('"Yes" removes the REST settings, the OAuth client and the client token', async () => {
			answers['Do you realy want to remove'] = 'Yes';
			const secrets = dbFluxRestSecrets(testWorkspaceRoot());
			const context = await remove(restState, secrets);
			await waitUntil(() => driver.run.commands.length > 0, () => 'no reload');

			const left = context.workspaceState.keys().filter(k => context.workspaceState.get(k) !== undefined);
			assert.deepStrictEqual(left, []);
			assert.deepStrictEqual(secrets, {});
		});
	});
});
