import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { removeDBFluxConfig } from '../../../helper/ConfigurationManager';
import { DBFluxConfigPanel } from '../../../ui/DBFluxConfigPanel';
import { CommandDriver } from '../../helpers/commandDriver';
import { FakeWebviews, IFakeWebviewPanel } from '../../helpers/fakeWebview';
import { fixtureProjects, levelAValues } from '../../helpers/fixtureProjects';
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
			messageAnswer: message => Object.entries(answers).find(([start]) => message.startsWith(start))?.[1],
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

	suite('Remove dbFlux configuration', () => {
		// the SINGLE fixture project (REST is always SINGLE) with the REST settings
		const restState = {
			...fixtureProjects.SINGLE.dbFluxState, dbFlux_CONN_MODE: 'REST',
			dbFlux_REST_SQL_URL: levelAValues.restUrl, dbFlux_REST_OAUTH_TOKEN_URL: levelAValues.restTokenUrl,
			dbFlux_REST_WORKSPACE: 'DEMO', dbFlux_REST_APP_SCHEMA: 'DEMO', dbFlux_REST_APP_ID_MAP: '100:200',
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

		test('"Yes" removes the REST settings and the OAuth client secret', async () => {
			answers['Do you realy want to remove'] = 'Yes';
			const secrets = { [secretKey('dbFlux_REST_OAUTH_BASIC_B64')]: levelAValues.restBasicB64 };
			const context = await remove(restState, secrets);
			await waitUntil(() => driver.run.commands.length > 0, () => 'no reload');

			const left = context.workspaceState.keys().filter(k => context.workspaceState.get(k) !== undefined);
			assert.deepStrictEqual(left, []);
			assert.deepStrictEqual(secrets, {});
		});
	});
});
