import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { showConfig } from '../../../helper/ConfigurationManager';
import { decodePassword } from '../../../helper/EnvFile';
import { GenerateDBFlowProjectProvider, registerCreateDBFlowProject } from '../../../provider/GenerateDBFlowProjectProvider';
import { CommandDriver } from '../../helpers/commandDriver';
import { FakeWebviews, IFakeWebviewPanel } from '../../helpers/fakeWebview';
import { dbFlowEnvFiles, levelAValues } from '../../helpers/fixtureProjects';
import { shellDir } from '../../helpers/paths';
import { clearTestWorkspace, closeAllEditors, fakeContext, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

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
			wiz_rest_app_id_map: '', wiz_app_id_map: '', wiz_rest_oauth_basic_b64: '', wiz_rest_uses_oauth: 'TRUE',
			wiz_clear_schema_on_init: 'NO', env_only: 'NO',
		});
	});

	test('Initialize (REST) forces SINGLE, derives the REST URLs from the prefix and hands over the app id map', async () => {
		const panel = await openPanel();
		await panel.send(restInitMessage);
		const [task] = await driver.waitForTasks();

		const apply = read('apply.env');
		assert.deepStrictEqual(['CONN_MODE', 'REST_SQL_URL', 'REST_OAUTH_TOKEN_URL', 'REST_WORKSPACE', 'REST_APP_SCHEMA', 'REST_APP_ID_MAP', 'REST_OAUTH_BASIC_B64', 'DB_TNS'].map(k => line(apply, k)), [
			'CONN_MODE=REST', `${'REST_SQL_URL'}=${restUrlPrefix}/demo/dbflow/deploy`, `REST_OAUTH_TOKEN_URL=${restUrlPrefix}/oauth/token`,
			'REST_WORKSPACE=demo', 'REST_APP_SCHEMA=DEMO', 'REST_APP_ID_MAP="1000:2000"', `REST_OAUTH_BASIC_B64=${levelAValues.restBasicB64}`, undefined,
		]);
		assert.strictEqual(line(read('build.env'), 'PROJECT_MODE'), 'PROJECT_MODE=SINGLE');

		const e = env(task);
		assert.deepStrictEqual(
			['wiz_conn_mode', 'wiz_project_mode', 'wiz_rest_sql_url', 'wiz_rest_oauth_token_url', 'wiz_rest_workspace', 'wiz_rest_app_schema', 'wiz_rest_oauth_basic_b64', 'wiz_rest_uses_oauth'].map(k => e[k]),
			['REST', 'S', `${restUrlPrefix}/demo/dbflow/deploy`, `${restUrlPrefix}/oauth/token`, 'demo', 'DEMO', levelAValues.restBasicB64, 'TRUE']);
		// dbFlow's setup.sh (test/dbflow.ref) reads the map as wiz_app_id_map; older versions read wiz_rest_app_id_map
		assert.strictEqual(e.wiz_app_id_map, '1000:2000');
		assert.strictEqual(e.wiz_rest_app_id_map, '1000:2000');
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

	test('Show config opens apply.env and build.env', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowEnvFiles('SINGLE'));
		showConfig(path.join(root, 'apply.env'), path.join(root, 'build.env'));

		const open = () => vscode.window.visibleTextEditors.map(e => path.basename(e.document.uri.fsPath)).sort();
		await waitUntil(() => open().length === 2, () => `open editors: ${open()}`);
		assert.deepStrictEqual(open(), ['apply.env', 'build.env']);
	});
});
