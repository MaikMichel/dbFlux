import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { showConfig } from '../../../helper/ConfigurationManager';
import { decodePassword, parseEnvFile } from '../../../helper/EnvFile';
import { GenerateDBFlowProjectProvider, registerCreateDBFlowProject } from '../../../provider/GenerateDBFlowProjectProvider';
import { CommandDriver } from '../../helpers/commandDriver';
import { FakeWebviews, IFakeWebviewPanel, runPage } from '../../helpers/fakeWebview';
import { withEnvironment } from '../../helpers/environment';
import { dbFlowEnvFiles, dbFlowRest, levelAValues } from '../../helpers/fixtureProjects';
import { shellDir } from '../../helpers/paths';
import { clearTestWorkspace, closeAllEditors, fakeContext, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A of Initialize / Configure Project structure (dbFlow): both commands open DBFlowConfigPanel.
// "Save" writes build.env and apply.env, "Save & Initialize" writes them and starts createDBFlow
// (create_dbflow.sh, which hands the wiz_* env to dbFlow's setup.sh, see b/createDBFlow.test.ts).
// Plus Show config of a dbFlow project, which opens apply.env and build.env.

// the page's save message: what the form sends with its defaults
export const sqlnetInitMessage = {
	command: 'saveAndInitialize', generateMode: 'generate', projectName: 'demo', connMode: 'SQLNET', projectType: 'SINGLE',
	buildBranch: 'build', createChangelogs: false, changeLogSchema: 'demo',
	dbConnection: levelAValues.tns, dbAdminUser: 'sys', dbAdminPwd: levelAValues.adminPwd, dbAppUser: 'demo', dbAppPwd: levelAValues.appPwd,
	restWorkspace: '', restAppSchema: '', restUrlPrefix: '', restAppIdMap: '', restOauthBasicB64: '', restUsesOauth: true,
	depotPath: '_depot', stageBranch: 'develop', sqlcli: 'sqlplus', logtopath: '_logs', clearSchemaOnInit: false,
	includeDefaultTools: true, defaultApps: '1000', defaulsModules: 'api',
};

const restUrlPrefix = 'https://snapshot-ords.example/ords';
export const restInitMessage = {
	...sqlnetInitMessage, connMode: 'REST', projectType: 'MULTI', dbConnection: '', dbAppPwd: '', dbAdminPwd: '',
	restWorkspace: 'demo', restAppSchema: 'DEMO', restUrlPrefix: `${restUrlPrefix}/`, restAppIdMap: '1000:2000', restOauthBasicB64: levelAValues.restBasicB64,
};

suite('Level A: dbFlow configuration panel', function () {
	this.timeout(10000);

	let webviews: FakeWebviews;
	let driver: CommandDriver;

	setup(() => {
		clearTestWorkspace();
		webviews = new FakeWebviews();
		driver = new CommandDriver(fakeContext(), {
			taskProvider: ctx => new GenerateDBFlowProjectProvider(ctx),
			skipCommands: ['workbench.action.reloadWindow'],
		});
	});

	teardown(async () => {
		webviews.dispose();
		driver.dispose();
		await closeAllEditors();
		clearTestWorkspace();
	});

	const read = (file: string) => fs.readFileSync(path.join(testWorkspaceRoot(), file), 'utf8');
	const line = (content: string, key: string) => content.split('\n').find(l => l.startsWith(`${key}=`));

	async function openPanel(command = 'dbFlux.initialize.dbFlow.Project'): Promise<IFakeWebviewPanel> {
		const handler = await driver.register(ctx => registerCreateDBFlowProject(command, ctx));
		await handler();
		const panel = webviews.single();
		await panel.waitForHtml();
		return panel;
	}

	const env = (task: vscode.Task) => (task.execution as vscode.ShellExecution).options!.env!;

	test('Initialize (SQLNET) writes build.env and apply.env and starts createDBFlow with the wiz_* env', async () => {
		const panel = await openPanel();
		await panel.send(sqlnetInitMessage);
		const [task] = await driver.waitForTasks();

		assert.deepStrictEqual(panel.posted, [{ type: 'saveResult', success: true, message: 'dbFlow configuration saved.' }]);
		const build = read('build.env');
		assert.deepStrictEqual(['PROJECT', 'PROJECT_MODE', 'APP_SCHEMA', 'WORKSPACE', 'BUILD_BRANCH'].map(k => line(build, k)),
			['PROJECT=demo', 'PROJECT_MODE=SINGLE', 'APP_SCHEMA=demo', 'WORKSPACE=demo', 'BUILD_BRANCH=build']);
		const apply = read('apply.env');
		assert.deepStrictEqual(['CONN_MODE', 'DB_TNS', 'DB_APP_USER', 'DB_ADMIN_USER', 'DEPOT_PATH', 'STAGE', 'SQLCLI', 'LOG_PATH'].map(k => line(apply, k)),
			['CONN_MODE=SQLNET', `DB_TNS=${levelAValues.tns}`, 'DB_APP_USER=demo', 'DB_ADMIN_USER=sys', 'DEPOT_PATH=_depot', 'STAGE=develop', 'SQLCLI=sqlplus', 'LOG_PATH=_logs']);
		// the passwords are written encoded, like dbFlow's setup.sh does
		assert.ok(!apply.includes(levelAValues.appPwd) && !apply.includes(levelAValues.adminPwd), apply);
		assert.strictEqual(decodePassword(line(apply, 'DB_APP_PWD')!.replace(/^DB_APP_PWD=/, '').replace(/^"|"$/g, '')), levelAValues.appPwd);

		assert.strictEqual(task.name, 'createDBFlow');
		assert.strictEqual((task.execution as vscode.ShellExecution).commandLine, path.join(shellDir, 'create_dbflow.sh').split(path.sep).join('/'));
		assert.deepStrictEqual(env(task), {
			wiz_conn_mode: 'SQLNET', wiz_project_name: 'demo', wiz_project_mode: 'S', wiz_build_branch: 'build',
			wiz_create_changelogs: 'N', wiz_chl_schema: 'demo',
			wiz_db_tns: levelAValues.tns, wiz_db_admin_user: 'sys', wiz_db_admin_pwd: levelAValues.adminPwd,
			wiz_db_app_user: 'demo', wiz_db_app_pwd: levelAValues.appPwd,
			wiz_depot_path: '_depot', wiz_stage: 'develop', wiz_sqlcli: 'sqlplus', wiz_with_tools: 'Y',
			wiz_apex_ids: '1000', wiz_rest_modules: 'api', wiz_logpath: '_logs',
			// unused in SQLNET: the page sends them empty, the panel falls back to the previous values (here the folder name)
			wiz_rest_workspace: vscode.workspace.name, wiz_rest_app_schema: vscode.workspace.name, wiz_rest_url_prefix: '', wiz_rest_sql_url: '', wiz_rest_oauth_token_url: '',
			wiz_rest_app_id_map: '', wiz_app_id_map: '', wiz_rest_oauth_basic_b64: '', wiz_rest_uses_oauth: 'TRUE', wiz_rest_client_token: '',
			wiz_clear_schema_on_init: 'NO', env_only: 'NO',
		});
	});

	test('Initialize (REST) forces SINGLE, derives the REST URLs from the prefix and hands over the app id map', async () => {
		const panel = await openPanel();
		await panel.send(restInitMessage);
		const [task] = await driver.waitForTasks();

		const apply = read('apply.env');
		assert.deepStrictEqual(['CONN_MODE', 'REST_SQL_URL', 'REST_OAUTH_TOKEN_URL', 'REST_WORKSPACE', 'REST_APP_SCHEMA', 'APP_ID_MAP', 'REST_OAUTH_BASIC_B64', 'DB_TNS'].map(k => line(apply, k)), [
			'CONN_MODE=REST', `${'REST_SQL_URL'}=${restUrlPrefix}/demo/dbflow/deploy`, `REST_OAUTH_TOKEN_URL=${restUrlPrefix}/demo/oauth/token`,
			'REST_WORKSPACE=demo', 'REST_APP_SCHEMA=DEMO', 'APP_ID_MAP="1000:2000"', `REST_OAUTH_BASIC_B64=${levelAValues.restBasicB64}`, undefined,
		]);
		assert.strictEqual(line(read('build.env'), 'PROJECT_MODE'), 'PROJECT_MODE=SINGLE');

		const e = env(task);
		assert.deepStrictEqual(
			['wiz_conn_mode', 'wiz_project_mode', 'wiz_rest_sql_url', 'wiz_rest_oauth_token_url', 'wiz_rest_workspace', 'wiz_rest_app_schema', 'wiz_rest_oauth_basic_b64', 'wiz_rest_uses_oauth'].map(k => e[k]),
			['REST', 'S', `${restUrlPrefix}/demo/dbflow/deploy`, `${restUrlPrefix}/demo/oauth/token`, 'demo', 'DEMO', levelAValues.restBasicB64, 'TRUE']);
		// dbFlow's setup.sh (test/dbflow.ref) reads the map as wiz_app_id_map; older versions read wiz_rest_app_id_map
		assert.strictEqual(e.wiz_app_id_map, '1000:2000');
		assert.strictEqual(e.wiz_rest_app_id_map, '1000:2000');
	});

	test('Initialize (REST) builds the URLs from the ORDS alias, not from the workspace', async () => {
		const panel = await openPanel();
		await panel.send({ ...restInitMessage, restOrdsAlias: 'myalias' });
		const [task] = await driver.waitForTasks();

		const urls = [`${restUrlPrefix}/myalias/dbflow/deploy`, `${restUrlPrefix}/myalias/oauth/token`];
		assert.deepStrictEqual([env(task).wiz_rest_sql_url, env(task).wiz_rest_oauth_token_url], urls);
		assert.deepStrictEqual([line(read('apply.env'), 'REST_SQL_URL'), line(read('apply.env'), 'REST_OAUTH_TOKEN_URL')], [`REST_SQL_URL=${urls[0]}`, `REST_OAUTH_TOKEN_URL=${urls[1]}`]);
		assert.strictEqual(env(task).wiz_rest_workspace, 'demo');
	});

	test('Environment only passes env_only=YES', async () => {
		const panel = await openPanel();
		await panel.send({ ...sqlnetInitMessage, generateMode: 'envOnly' });
		const [task] = await driver.waitForTasks();

		assert.strictEqual(env(task).env_only, 'YES');
	});

	test('an invalid project name is reported to the page: no file is written and no task starts', async () => {
		const panel = await openPanel();
		await panel.send({ ...sqlnetInitMessage, projectName: '1x' });

		assert.deepStrictEqual(panel.posted, [{ type: 'saveResult', success: false,
			message: 'Project name must start with a letter, contain only letters, numbers, and underscores, and be at least 3 characters.' }]);
		assert.deepStrictEqual(fs.readdirSync(testWorkspaceRoot()), []);
		assert.deepStrictEqual(driver.run.tasks, []);
	});

	test('REST without the OAuth client is refused', async () => {
		const panel = await openPanel();
		await panel.send({ ...restInitMessage, restOauthBasicB64: '' });

		assert.deepStrictEqual(panel.posted, [{ type: 'saveResult', success: false, message: 'REST mode requires REST URLs, workspace, app schema, and OAuth Basic B64.' }]);
		assert.deepStrictEqual(driver.run.tasks, []);
	});

	test('Apply.env only can be saved, not initialized', async () => {
		writeProjectFiles(testWorkspaceRoot(), dbFlowEnvFiles('SINGLE'));
		const panel = await openPanel('dbFlux.configure.dbFlow.Project');
		await panel.send({ ...sqlnetInitMessage, generateMode: 'applyOnly' });

		assert.deepStrictEqual(panel.posted, [{ type: 'saveResult', success: false, message: 'Apply.env only mode can only be saved, not initialized.' }]);
		assert.deepStrictEqual(driver.run.tasks, []);
	});

	test('Configure shows the existing files, the password only masked, and Save keeps it without starting a task', async () => {
		writeProjectFiles(testWorkspaceRoot(), dbFlowEnvFiles('MULTI'));
		const panel = await openPanel('dbFlux.configure.dbFlow.Project');
		const html = panel.html();

		assert.strictEqual(panel.title, 'dbFlow Configuration');
		assert.ok(html.includes('value="demo_multi"') && html.includes('value="demo_multi_depl"') && html.includes(`value="${levelAValues.tns}"`), 'project values');
		assert.ok(!html.includes(levelAValues.appPwd), 'the password itself never reaches the page');
		assert.ok(html.includes('value="••••••••"'));

		await panel.send({ ...sqlnetInitMessage, command: 'save', projectName: 'demo_multi', projectType: 'MULTI', dbAppUser: 'demo_multi_depl', dbAppPwd: '••••••••', dbAdminPwd: '' });

		assert.deepStrictEqual(driver.run.tasks, []);
		assert.ok(driver.run.infos[0]?.startsWith('dbFlow configuration saved'), JSON.stringify(driver.run.infos));
		const apply = read('apply.env');
		assert.strictEqual(decodePassword(line(apply, 'DB_APP_PWD')!.replace(/^DB_APP_PWD=/, '').replace(/^"|"$/g, '')), levelAValues.appPwd);
		assert.strictEqual(line(read('build.env'), 'PROJECT_MODE'), 'PROJECT_MODE=MULTI');
	});

	suite('buttons (#132)', () => {
		const buttons = (panel: IFakeWebviewPanel) => [...panel.html().matchAll(/<button[^>]*onclick="save\('(\w+)'\)"/g)].map(m => m[1]);

		test('a folder without build.env offers Save & Initialize', async () => {
			assert.deepStrictEqual(buttons(await openPanel()), ['saveAndInitialize']);
		});

		test('a configured project offers Save', async () => {
			writeProjectFiles(testWorkspaceRoot(), dbFlowEnvFiles('SINGLE'));
			assert.deepStrictEqual(buttons(await openPanel('dbFlux.configure.dbFlow.Project')), ['save']);
		});

		test('a cloned project (build.env only) offers Save, which writes apply.env, keeps the names and starts no task', async () => {
			writeProjectFiles(testWorkspaceRoot(), { 'build.env': 'PROJECT=demo\nPROJECT_MODE=SINGLE\nAPP_SCHEMA=demo_owner\nWORKSPACE=demo_ws\n' });
			const panel = await openPanel('dbFlux.configure.dbFlow.Project');
			assert.deepStrictEqual(buttons(panel), ['save']);

			await panel.send({ ...sqlnetInitMessage, command: 'save' });
			assert.deepStrictEqual(['APP_SCHEMA', 'WORKSPACE'].map(k => line(read('build.env'), k)), ['APP_SCHEMA=demo_owner', 'WORKSPACE=demo_ws']);
			assert.strictEqual(line(read('apply.env'), 'DB_APP_USER'), 'DB_APP_USER=demo');
			assert.deepStrictEqual(driver.run.tasks, []);
		});

		test('a cloned project: Apply.env only leaves build.env as it is', async () => {
			const buildEnv = 'PROJECT=demo\nPROJECT_MODE=SINGLE\nAPP_SCHEMA=demo_owner\n';
			writeProjectFiles(testWorkspaceRoot(), { 'build.env': buildEnv });
			const panel = await openPanel('dbFlux.configure.dbFlow.Project');
			await panel.send({ ...sqlnetInitMessage, command: 'save', generateMode: 'applyOnly' });
			assert.strictEqual(read('build.env'), buildEnv);
			assert.strictEqual(line(read('apply.env'), 'DB_APP_USER'), 'DB_APP_USER=demo');
		});
	});

	suite('schema and workspace names of build.env (#88)', () => {
		const keys = ['PROJECT', 'PROJECT_MODE', 'APP_SCHEMA', 'DATA_SCHEMA', 'LOGIC_SCHEMA', 'WORKSPACE'];
		const custom = {
			SINGLE: ['PROJECT=demo', 'PROJECT_MODE=SINGLE', 'APP_SCHEMA=demo_owner', 'WORKSPACE=demo_ws'],
			MULTI: ['PROJECT=demo', 'PROJECT_MODE=MULTI', 'APP_SCHEMA=ui', 'DATA_SCHEMA=tables', 'LOGIC_SCHEMA=code', 'WORKSPACE=demo_ws'],
		};

		// the names in build.env after a project with these lines is saved with the changes
		async function saved(buildEnv: string[], changes: Record<string, unknown>): Promise<string[]> {
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), 'build.env': [...buildEnv, ''].join('\n') });
			const panel = await openPanel('dbFlux.configure.dbFlow.Project');
			await panel.send({ ...sqlnetInitMessage, command: 'save', ...changes });
			assert.deepStrictEqual(panel.posted.map((m: any) => m.success), [true]);
			const lines = read('build.env').split('\n');
			return keys.flatMap(key => lines.filter(l => l.startsWith(`${key}=`)));
		}

		for (const mode of ['SINGLE', 'MULTI'] as const) {
			test(`${mode}: Save without a change keeps them`, async () => {
				assert.deepStrictEqual(await saved(custom[mode], { projectType: mode }), custom[mode]);
			});

			test(`${mode}: a new project name does not change them`, async () => {
				assert.deepStrictEqual(await saved(custom[mode], { projectType: mode, projectName: 'other' }), ['PROJECT=other', ...custom[mode].slice(1)]);
			});
		}

		test('SINGLE to MULTI keeps the names and derives the missing ones', async () => {
			assert.deepStrictEqual(await saved(custom.SINGLE, { projectType: 'MULTI' }),
				['PROJECT=demo', 'PROJECT_MODE=MULTI', 'APP_SCHEMA=demo_owner', 'DATA_SCHEMA=demo_data', 'LOGIC_SCHEMA=demo_logic', 'WORKSPACE=demo_ws']);
		});

		test('MULTI to SINGLE drops the data and logic schema: dbFlow would still use them', async () => {
			assert.deepStrictEqual(await saved(custom.MULTI, { projectType: 'SINGLE' }),
				['PROJECT=demo', 'PROJECT_MODE=SINGLE', 'APP_SCHEMA=ui', 'WORKSPACE=demo_ws']);
		});

		test('an empty or missing name is derived from the project name', async () => {
			assert.deepStrictEqual(await saved(['PROJECT=demo', 'PROJECT_MODE=SINGLE', 'APP_SCHEMA='], {}),
				['PROJECT=demo', 'PROJECT_MODE=SINGLE', 'APP_SCHEMA=demo', 'WORKSPACE=demo']);
		});
	});

	suite('deployment user (#145)', () => {
		async function openPage(mode: string, dbAppUser: string) {
			const build = `PROJECT=demo\nPROJECT_MODE=${mode}\n`;
			writeProjectFiles(testWorkspaceRoot(), { 'build.env': build, 'apply.env': `CONN_MODE=SQLNET\nDB_APP_USER=${dbAppUser}\n` });
			return runPage((await openPanel('dbFlux.configure.dbFlow.Project')).html());
		}

		for (const [mode, user] of [['FLEX', 'demo'], ['MULTI', 'demo'], ['SINGLE', 'demo_depl'], ['SINGLE', 'demo'], ['FLEX', 'demo_depl']]) {
			test(`${mode}: opening the panel keeps the stored user ${user}`, async () => {
				assert.strictEqual((await openPage(mode, user)).value('dbAppUser'), user);
			});
		}

		test('the default of the mode before follows a change of the project mode', async () => {
			const page = await openPage('SINGLE', 'demo');
			page.change('projectType', 'MULTI', 'onProjectModeChange');
			assert.strictEqual(page.value('dbAppUser'), 'demo_depl');
			page.change('projectType', 'SINGLE', 'onProjectModeChange');
			assert.strictEqual(page.value('dbAppUser'), 'demo');
		});

		test('another user stays when the project mode changes, an empty one gets the default', async () => {
			const page = await openPage('FLEX', 'demo');
			page.change('projectType', 'MULTI', 'onProjectModeChange');
			assert.strictEqual(page.value('dbAppUser'), 'demo');
			page.change('dbAppUser', '', 'onProjectModeChange');
			assert.strictEqual(page.value('dbAppUser'), 'demo_depl');
		});
	});

	suite('REST settings (#30)', () => {
		const mask = '••••••••';
		const restKeys = ['REST_USES_OAUTH', 'REST_OAUTH_BASIC_B64', 'REST_CLIENT_TOKEN', 'REST_ALLOW_HTTP', 'REST_PROXY'];
		let environment: ReturnType<typeof withEnvironment>;

		setup(() => { environment = withEnvironment({ REST_CLIENT_TOKEN: undefined, REST_OAUTH_BASIC_B64: undefined, REST_ALLOW_HTTP: undefined }); });
		teardown(() => environment.dispose());

		// what the page of an existing REST project sends when nothing is changed
		const unchanged = { ...restInitMessage, command: 'save', projectType: 'SINGLE', restUrlPrefix, restAppIdMap: '', restOauthBasicB64: mask, restUsesOauth: true,
			restClientToken: mask, restAllowHttp: false, restProxy: '' };

		async function openRestProject(replace: Record<string, string> = {}): Promise<IFakeWebviewPanel> {
			const files = dbFlowRest();
			let apply = files['apply.env'].split('\n').filter(l => !Object.keys(replace).some(key => l.startsWith(`${key}=`))).join('\n');
			apply += Object.values(replace).map(l => `${l}\n`).join('');
			writeProjectFiles(testWorkspaceRoot(), { ...files, 'apply.env': apply });
			return openPanel('dbFlux.configure.dbFlow.Project');
		}
		// every line that assigns the key, comments left out
		const assignments = (key: string) => read('apply.env').split('\n').filter(l => new RegExp(`^\\s*(export\\s+)?${key}=`).test(l));

		test('a project without the new settings: OAuth is checked, http is not, and Save adds no client token', async () => {
			const panel = await openRestProject({ REST_CLIENT_TOKEN: '' });
			assert.match(panel.html(), /id="restUsesOauth"[^>]*checked/);
			assert.doesNotMatch(panel.html(), /id="restAllowHttp"[^>]*checked/);
			assert.ok(panel.html().includes('id="restClientToken" value=""'));

			await panel.send({ ...unchanged, restClientToken: '' });
			assert.deepStrictEqual(restKeys.flatMap(assignments), ['REST_USES_OAUTH=TRUE', `REST_OAUTH_BASIC_B64=${levelAValues.restBasicB64}`, 'REST_PROXY=']);
			// the hint names where the token comes from (gap G13)
			assert.match(read('apply.env'), /^# REST_CLIENT_TOKEN=.*rest_compile install script/m);
			assert.ok(!read('apply.env').includes('rest_compile_api_client'));
			assert.ok(!panel.html().includes('rest_compile_api_client'));
		});

		test('Save keeps the hand-maintained lines exactly as they are', async () => {
			const handMade = {
				REST_CLIENT_TOKEN: 'REST_CLIENT_TOKEN="a \\"b\\" \\$c"   # from the install output',
				REST_PROXY: "REST_PROXY='http://user:proxy-secret@proxy.example:3128'",
				REST_ALLOW_HTTP: 'export REST_ALLOW_HTTP=true # local ORDS',
			};
			const panel = await openRestProject(handMade);
			const html = panel.html();
			assert.ok(html.includes(`id="restClientToken" value="${mask}"`));
			assert.ok(html.includes(`id="restProxy" value="http://user:${mask}@proxy.example:3128"`), 'the password of the proxy is masked');
			assert.ok(!html.includes('proxy-secret'));
			assert.match(html, /id="restAllowHttp"[^>]*checked/);

			await panel.send({ ...unchanged, restAllowHttp: true, restProxy: `http://user:${mask}@proxy.example:3128` });
			for (const [key, line] of Object.entries(handMade)) {
				assert.deepStrictEqual(assignments(key), [line]);
			}
		});

		test('Save in SQLNET mode keeps the hand-maintained lines too', async () => {
			const panel = await openRestProject({ REST_PROXY: 'REST_PROXY=http://proxy.example', REST_ALLOW_HTTP: 'REST_ALLOW_HTTP=TRUE' });
			await panel.send({ ...sqlnetInitMessage, command: 'save' });

			assert.deepStrictEqual(['CONN_MODE', 'REST_CLIENT_TOKEN', 'REST_PROXY', 'REST_ALLOW_HTTP'].flatMap(assignments),
				['CONN_MODE=SQLNET', `REST_CLIENT_TOKEN="${levelAValues.restClientToken}"`, 'REST_PROXY=http://proxy.example', 'REST_ALLOW_HTTP=TRUE']);
		});

		test('a value of the environment is neither shown nor written, a reference stays a reference', async () => {
			Object.assign(process.env, { REST_CLIENT_TOKEN: 'env-token', REST_OAUTH_BASIC_B64: 'ZW52LWI2NA==', REST_ALLOW_HTTP: 'TRUE', CI_SETTING: 'FALSE' });
			try {
				const panel = await openRestProject({ REST_OAUTH_BASIC_B64: '', REST_CLIENT_TOKEN: '', REST_USES_OAUTH: 'REST_USES_OAUTH=${CI_SETTING}', REST_PROXY: 'REST_PROXY="${CI_SETTING}"' });
				assert.doesNotMatch(panel.html(), /id="restAllowHttp"[^>]*checked/);
				assert.doesNotMatch(panel.html(), /id="restUsesOauth"[^>]*checked/);

				await panel.send({ ...unchanged, restUsesOauth: false, restOauthBasicB64: '', restClientToken: '', restProxy: '${CI_SETTING}' });
				assert.deepStrictEqual(restKeys.flatMap(assignments), ['REST_USES_OAUTH=${CI_SETTING}', 'REST_OAUTH_BASIC_B64=', 'REST_PROXY="${CI_SETTING}"']);
				assert.ok(!/env-token|ZW52LWI2NA/.test(read('apply.env') + panel.html()));
			} finally {
				delete process.env.CI_SETTING;
			}
		});

		test('OAuth mode accepts a Basic B64 that only the environment has', async () => {
			process.env.REST_OAUTH_BASIC_B64 = 'ZW52LWI2NA==';
			const panel = await openRestProject({ REST_OAUTH_BASIC_B64: '' });
			await panel.send({ ...unchanged, restOauthBasicB64: '' });

			assert.deepStrictEqual(panel.posted, [{ type: 'saveResult', success: true, message: 'dbFlow configuration saved.' }]);
			assert.deepStrictEqual(assignments('REST_OAUTH_BASIC_B64'), ['REST_OAUTH_BASIC_B64=']);
		});

		suite('REST URLs', () => {
			const base = 'https://ords.example/ords';
			const urlLines = (sql: string, token: string) => ({ REST_SQL_URL: `REST_SQL_URL=${sql}`, REST_OAUTH_TOKEN_URL: `REST_OAUTH_TOKEN_URL=${token}` });
			// what the installer prints; the ORDS alias is not the workspace name (DEMO)
			const installed = urlLines(`${base}/myalias/dbflow/deploy`, `${base}/myalias/oauth/token`);
			const urls = () => ['REST_SQL_URL', 'REST_OAUTH_TOKEN_URL'].flatMap(assignments);
			// the value a field of the rendered page has: the page sends it back when nothing is changed
			const field = (panel: IFakeWebviewPanel, id: string) => new RegExp(`id="${id}" value="([^"]*)"`).exec(panel.html())![1];
			const shown = (panel: IFakeWebviewPanel) => ({ ...unchanged, restWorkspace: field(panel, 'restWorkspace'), restUrlPrefix: field(panel, 'restUrlPrefix'), restOrdsAlias: field(panel, 'restOrdsAlias') });

			for (const [name, lines, prefix] of [
				['with an ORDS alias that is not the workspace', installed, base],
				['with a token URL without the alias', urlLines(`${base}/DEMO/dbflow/deploy`, `${base}/oauth/token`), base],
				['without a context root', urlLines('https://apex.example/myalias/dbflow/deploy', 'https://apex.example/myalias/oauth/token'), 'https://apex.example'],
				['that cannot be split', urlLines('https://gw.example/deploy', 'https://login.example/token?tenant=1'), ''],
				['with only a token URL that can be split', urlLines('https://gw.example/deploy', `${base}/myalias/oauth/token`), base],
				['written by hand', {
					REST_SQL_URL: `export REST_SQL_URL="${base}/myalias/dbflow/deploy"   # from the install output`,
					REST_OAUTH_TOKEN_URL: 'REST_OAUTH_TOKEN_URL="${ORDS_URL}/oauth/token"',
				}, base],
			] as const) {
				test(`Save keeps existing URLs ${name}`, async () => {
					const panel = await openRestProject(lines);
					assert.strictEqual(field(panel, 'restUrlPrefix'), prefix);

					await panel.send(shown(panel));
					await panel.send(shown(panel));
					assert.deepStrictEqual(panel.posted, Array(2).fill({ type: 'saveResult', success: true, message: 'dbFlow configuration saved.' }));
					assert.deepStrictEqual(urls(), Object.values(lines));
				});
			}

			test('a changed prefix keeps the ORDS alias in both URLs', async () => {
				const panel = await openRestProject(installed);
				const changed = { ...shown(panel), restUrlPrefix: 'https://new.example/ords/' };
				const expected = Object.values(urlLines('https://new.example/ords/myalias/dbflow/deploy', 'https://new.example/ords/myalias/oauth/token'));
				await panel.send(changed);
				assert.deepStrictEqual(urls(), expected);
				await panel.send(changed);
				assert.deepStrictEqual(urls(), expected);
			});

			test('a changed prefix keeps the alias of a token URL when the SQL URL has none', async () => {
				const panel = await openRestProject(urlLines('https://gw.example/deploy', `${base}/myalias/oauth/token`));
				await panel.send({ ...shown(panel), restUrlPrefix: 'https://new.example/ords' });
				assert.deepStrictEqual(urls(), Object.values(urlLines('https://new.example/ords/myalias/dbflow/deploy', 'https://new.example/ords/myalias/oauth/token')));
			});

			test('a prefix entered for URLs that cannot be split replaces them', async () => {
				const panel = await openRestProject(urlLines('https://gw.example/deploy', 'https://login.example/token'));
				await panel.send({ ...shown(panel), restUrlPrefix: base });
				assert.deepStrictEqual(urls(), Object.values(urlLines(`${base}/demo/dbflow/deploy`, `${base}/demo/oauth/token`)));
			});

			test('the alias field shows the alias of the URLs, a changed one is written to both', async () => {
				const panel = await openRestProject(installed);
				assert.strictEqual(field(panel, 'restOrdsAlias'), 'myalias');

				await panel.send({ ...shown(panel), restOrdsAlias: ' other ' });
				assert.deepStrictEqual(urls(), Object.values(urlLines(`${base}/other/dbflow/deploy`, `${base}/other/oauth/token`)));
			});

			test('a changed workspace or app schema leaves the URLs alone, also when they hold the workspace name', async () => {
				const lines = urlLines(`${base}/DEMO/dbflow/deploy`, `${base}/oauth/token`);
				const panel = await openRestProject(lines);
				await panel.send({ ...shown(panel), restWorkspace: 'OTHER', restAppSchema: 'OTHER_APP' });

				assert.deepStrictEqual(['REST_WORKSPACE', 'REST_APP_SCHEMA'].flatMap(assignments), ['REST_WORKSPACE=OTHER', 'REST_APP_SCHEMA=OTHER_APP']);
				assert.deepStrictEqual(urls(), Object.values(lines));
			});

			test('an emptied alias is unchanged, one with a slash or a blank is refused', async () => {
				const panel = await openRestProject(installed);
				await panel.send({ ...shown(panel), restOrdsAlias: '' });
				assert.deepStrictEqual(urls(), Object.values(installed));

				panel.posted.length = 0;
				for (const restOrdsAlias of ['a/b', 'a b', 'a?b']) {
					await panel.send({ ...shown(panel), restOrdsAlias });
				}
				assert.deepStrictEqual(panel.posted, Array(3).fill({ type: 'saveResult', success: false, message: 'The ORDS alias is one part of the URL: no blanks and none of / ? #.' }));
				assert.deepStrictEqual(urls(), Object.values(installed));
			});

			test('a project without URLs offers the lowercase app schema as alias', async () => {
				const panel = await openRestProject({ REST_SQL_URL: '', REST_OAUTH_TOKEN_URL: '', REST_APP_SCHEMA: 'REST_APP_SCHEMA=DEMO_APP' });
				assert.strictEqual(field(panel, 'restOrdsAlias'), 'demo_app');

				await panel.send({ ...shown(panel), restUrlPrefix: base, restAppSchema: 'NEW_APP', restOrdsAlias: '' });
				assert.deepStrictEqual(urls(), Object.values(urlLines(`${base}/new_app/dbflow/deploy`, `${base}/new_app/oauth/token`)));
			});

			test('turning OAuth on adds only the missing token URL', async () => {
				const panel = await openRestProject({ ...installed, REST_OAUTH_TOKEN_URL: '', REST_USES_OAUTH: 'REST_USES_OAUTH=FALSE' });
				await panel.send({ ...shown(panel), restUsesOauth: false });
				assert.deepStrictEqual(urls(), [installed.REST_SQL_URL, 'REST_OAUTH_TOKEN_URL=']);
				await panel.send(shown(panel));
				assert.deepStrictEqual(urls(), Object.values(installed));
			});

			test('Save in SQLNET mode and back keeps the URLs', async () => {
				const panel = await openRestProject(installed);
				await panel.send({ ...shown(panel), connMode: 'SQLNET' });
				assert.deepStrictEqual(urls(), Object.values(installed));
				await panel.send(shown(panel));
				assert.deepStrictEqual(urls(), Object.values(installed));
			});

			test('URLs changed in apply.env while the panel is open are kept', async () => {
				const panel = await openRestProject(installed);
				const file = path.join(testWorkspaceRoot(), 'apply.env');
				fs.writeFileSync(file, read('apply.env').replace(/ords\.example/g, 'moved.example'));
				await panel.send(shown(panel));
				assert.deepStrictEqual(urls(), Object.values(installed).map(l => l.replace('ords.example', 'moved.example')));
			});

			test('Save & Initialize hands the kept URLs to create_dbflow.sh', async () => {
				const panel = await openRestProject(installed);
				await panel.send({ ...shown(panel), command: 'saveAndInitialize' });
				const [task] = await driver.waitForTasks();
				assert.deepStrictEqual([env(task).wiz_rest_sql_url, env(task).wiz_rest_oauth_token_url], [`${base}/myalias/dbflow/deploy`, `${base}/myalias/oauth/token`]);
			});
		});

		test('changed settings are written once, quoted for bash', async () => {
			const panel = await openRestProject({ REST_PROXY: 'REST_PROXY=http://user:proxy-secret@old.example', REST_ALLOW_HTTP: 'REST_ALLOW_HTTP=TRUE' });
			await panel.send({ ...unchanged, restClientToken: 'new "token" $x', restAllowHttp: false, restProxy: `http://user:${mask}@new.example` });

			assert.deepStrictEqual(assignments('REST_CLIENT_TOKEN'), ['REST_CLIENT_TOKEN="new \\"token\\" \\$x"']);
			assert.deepStrictEqual(assignments('REST_ALLOW_HTTP'), []);
			assert.deepStrictEqual(assignments('REST_PROXY'), ['REST_PROXY=http://user:proxy-secret@new.example']);

			await panel.send({ ...unchanged, restAllowHttp: true, restProxy: '' });
			assert.deepStrictEqual(restKeys.slice(2).flatMap(assignments), ['REST_CLIENT_TOKEN="new \\"token\\" \\$x"', 'REST_ALLOW_HTTP=TRUE', 'REST_PROXY=']);
		});

		suite('references to a variable', () => {
			const environmentValues = { CI_PW: 'env-secret', CI_HOST: 'env.example' };
			let references: ReturnType<typeof withEnvironment>;
			setup(() => { references = withEnvironment(environmentValues); });
			teardown(() => references.dispose());

			const shownProxy = (panel: IFakeWebviewPanel) => /id="restProxy" value="([^"]*)"/.exec(panel.html())![1].replace(/&quot;/g, '"');
			const readBack = (key: string) => parseEnvFile(read('apply.env'), { ...environmentValues }).values[key];

			// stored line, what the page shows, the edit of the user, the line written, the proxy it means
			const edits: [string, string, string, [string, string], string, string][] = [
				['the password', 'REST_PROXY="http://u:${CI_PW}@old:8080"', `http://u:${mask}@old:8080`, ['old', 'new'],
					'REST_PROXY="http://u:${CI_PW}@new:8080"', 'http://u:env-secret@new:8080'],
				['the password, without quotes', 'REST_PROXY=http://u:$CI_PW@old:8080', `http://u:${mask}@old:8080`, ['old', 'new'],
					'REST_PROXY="http://u:${CI_PW}@new:8080"', 'http://u:env-secret@new:8080'],
				['a part of the password', 'REST_PROXY="http://u:${CI_PW}-\\$a\\"\\${CI_PW}@old:8080"', `http://u:${mask}@old:8080`, ['old', 'new'],
					'REST_PROXY="http://u:${CI_PW}-\\$a\\"\\${CI_PW}@new:8080"', 'http://u:env-secret-$a"${CI_PW}@new:8080'],
				['the host', 'REST_PROXY="http://u:lit$eral@${CI_HOST}:8080"', `http://u:${mask}@\${CI_HOST}:8080`, ['8080', '9090'],
					'REST_PROXY="http://u:lit${eral}@${CI_HOST}:9090"', 'http://u:lit@env.example:9090'],
				['a variable the user enters', 'REST_PROXY=http://old:8080', 'http://old:8080', ['old', '${CI_HOST}'],
					'REST_PROXY="http://${CI_HOST}:8080"', 'http://env.example:8080'],
			];
			for (const [name, stored, shown, [from, to], written, meant] of edits) {
				test(`REST_PROXY keeps ${name}, also when it is saved twice`, async () => {
					const panel = await openRestProject({ REST_PROXY: stored });
					assert.strictEqual(shownProxy(panel), shown);
					assert.ok(!/env-secret|CI_PW/.test(panel.html()), 'neither the password nor its variable reaches the page');

					await panel.send({ ...unchanged, restProxy: shown });
					assert.deepStrictEqual(assignments('REST_PROXY'), [stored]);
					for (let i = 0; i < 2; i++) {
						await panel.send({ ...unchanged, restProxy: shown.replace(from, to) });
						assert.deepStrictEqual(assignments('REST_PROXY'), [written]);
						assert.strictEqual(readBack('REST_PROXY'), meant);
					}
				});
			}

			test('a $ the user enters is a $, only ${NAME} is a variable', async () => {
				const panel = await openRestProject({ REST_PROXY: 'REST_PROXY="http://u:${CI_PW}@old:8080"' });
				await panel.send({ ...unchanged, restProxy: 'http://u:a$CI_PW@new:8080' });
				assert.strictEqual(readBack('REST_PROXY'), 'http://u:a$CI_PW@new:8080');
			});

			test('APP_ID_MAP is written as it was, without another pair of quotes', async () => {
				const line = 'APP_ID_MAP="${CI_HOST}:1"';
				const panel = await openRestProject({ APP_ID_MAP: line });
				await panel.send({ ...unchanged, restAppIdMap: '"${CI_HOST}:1"' });
				assert.deepStrictEqual(assignments('APP_ID_MAP'), [line]);
			});
		});

		// dbFlow 4.0.0 reads APP_ID_MAP and drops REST_APP_ID_MAP
		suite('app id map (#138)', () => {
			const shownMap = (panel: IFakeWebviewPanel) => /id="restAppIdMap" value="([^"]*)"/.exec(panel.html())![1];

			test('the map setup.sh wrote is shown, and emptying the field removes it', async () => {
				const panel = await openRestProject({ APP_ID_MAP: 'APP_ID_MAP="100:200"' });
				assert.strictEqual(shownMap(panel), '100:200');

				await panel.send({ ...unchanged, restAppIdMap: '100:300' });
				assert.deepStrictEqual(assignments('APP_ID_MAP'), ['APP_ID_MAP="100:300"']);
				await panel.send({ ...unchanged, restAppIdMap: '' });
				assert.deepStrictEqual(assignments('APP_ID_MAP'), []);
			});

			test('a map under the old name moves to APP_ID_MAP', async () => {
				const panel = await openRestProject({ REST_APP_ID_MAP: 'REST_APP_ID_MAP="100:200"' });
				assert.strictEqual(shownMap(panel), '100:200');

				await panel.send({ ...unchanged, restAppIdMap: '100:200' });
				assert.deepStrictEqual([assignments('APP_ID_MAP'), assignments('REST_APP_ID_MAP')], [['APP_ID_MAP="100:200"'], []]);
			});

			test('a map under the old name moves to APP_ID_MAP when the save switches to SQLNET (#145)', async () => {
				const panel = await openRestProject({ REST_APP_ID_MAP: 'REST_APP_ID_MAP="100:200"' });
				await panel.send({ ...sqlnetInitMessage, command: 'save' });
				assert.deepStrictEqual([assignments('APP_ID_MAP'), assignments('REST_APP_ID_MAP')], [['APP_ID_MAP="100:200"'], []]);
			});

			test('switching to SQLNET keeps an APP_ID_MAP next to the old name (#145)', async () => {
				const line = 'APP_ID_MAP="100:200"';
				const panel = await openRestProject({ REST_APP_ID_MAP: 'REST_APP_ID_MAP="1:2"', APP_ID_MAP: line });
				await panel.send({ ...sqlnetInitMessage, command: 'save' });
				assert.deepStrictEqual([assignments('APP_ID_MAP'), assignments('REST_APP_ID_MAP')], [[line], []]);
			});

			test('APP_ID_MAP wins over the old name', async () => {
				const panel = await openRestProject({ REST_APP_ID_MAP: 'REST_APP_ID_MAP="1:2"', APP_ID_MAP: 'APP_ID_MAP="100:200"' });
				assert.strictEqual(shownMap(panel), '100:200');
			});

			test('saving in SQLNET keeps the line of the file, whatever the hidden field holds', async () => {
				const line = "export APP_ID_MAP='100:200'  # test";
				const panel = await openRestProject({ APP_ID_MAP: line });
				await panel.send({ ...sqlnetInitMessage, command: 'save', restAppIdMap: '7:8' });
				assert.strictEqual(assignments('CONN_MODE')[0], 'CONN_MODE=SQLNET');
				assert.deepStrictEqual(assignments('APP_ID_MAP'), [line]);
			});
		});

		test('every field reads back as it was entered or stored, also with blanks and brackets', async () => {
			const tns = '(DESCRIPTION=(ADDRESS=(HOST=db)(PORT=1521)))';
			const panel = await openRestProject({ LOG_PATH: 'LOG_PATH="my logs"', DEPOT_PATH: 'DEPOT_PATH=~/depot' });
			const field = (id: string) => new RegExp(`id="${id}" value="([^"]*)"`).exec(panel.html())![1];
			assert.deepStrictEqual([field('logtopath'), field('depotPath')], ['my logs', '~/depot']);
			await panel.send({ ...sqlnetInitMessage, command: 'save', logtopath: field('logtopath'), depotPath: field('depotPath'), dbConnection: tns });

			const { values } = parseEnvFile(read('apply.env'), { HOME: '/home/me' });
			assert.deepStrictEqual([values.LOG_PATH, values.DEPOT_PATH, values.DB_TNS], ['my logs', '/home/me/depot', tns]);
		});

		test('token-only mode is saved without token URL and Basic B64', async () => {
			const panel = await openRestProject({ REST_OAUTH_BASIC_B64: '', REST_OAUTH_TOKEN_URL: '' });
			await panel.send({ ...unchanged, restUsesOauth: false, restOauthBasicB64: '' });

			assert.deepStrictEqual(panel.posted, [{ type: 'saveResult', success: true, message: 'dbFlow configuration saved.' }]);
			assert.deepStrictEqual(assignments('REST_USES_OAUTH'), ['REST_USES_OAUTH=FALSE']);
			assert.deepStrictEqual(assignments('REST_CLIENT_TOKEN'), [`REST_CLIENT_TOKEN="${levelAValues.restClientToken}"`]);
		});

		test('Initialize hands a new client token to create_dbflow.sh, a stored one stays in apply.env', async () => {
			const panel = await openPanel();
			await panel.send({ ...restInitMessage, restUsesOauth: false, restOauthBasicB64: '', restClientToken: 'new-token' });
			await driver.waitForTasks();
			await panel.send({ ...restInitMessage, restClientToken: mask });
			const [first, second] = (await driver.waitForTasks(2)).map(env);

			assert.deepStrictEqual([first.wiz_rest_client_token, first.wiz_rest_uses_oauth, first.wiz_rest_oauth_basic_b64], ['new-token', 'FALSE', '']);
			assert.strictEqual(second.wiz_rest_client_token, '');
			assert.deepStrictEqual(assignments('REST_CLIENT_TOKEN'), ['REST_CLIENT_TOKEN=new-token']);
		});

		test('a line break in the client token or the proxy is refused', async () => {
			const panel = await openRestProject();
			const before = read('apply.env');
			await panel.send({ ...unchanged, restClientToken: 'a\nDB_TNS=x' });
			await panel.send({ ...unchanged, restProxy: 'http://p\r\nDB_TNS=x' });

			const refused = { type: 'saveResult', success: false, message: 'The client token and the proxy must not contain a line break.' };
			assert.deepStrictEqual(panel.posted, [refused, refused]);
			assert.strictEqual(read('apply.env'), before);
		});
	});

	test('Show config opens apply.env and build.env', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowEnvFiles('SINGLE'));
		await showConfig(path.join(root, 'apply.env'), path.join(root, 'build.env'));

		const visible = vscode.window.visibleTextEditors.map(e => [path.basename(e.document.uri.fsPath), e.viewColumn]);
		assert.deepStrictEqual(visible.sort(), [['apply.env', vscode.ViewColumn.One], ['build.env', vscode.ViewColumn.Two]]);
	});
});
