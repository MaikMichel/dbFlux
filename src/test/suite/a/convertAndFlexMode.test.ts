import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { decodePassword } from '../../../helper/EnvFile';
import { getProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { ConvertToDBFlowProvider, registerConvert2dbFLow } from '../../../provider/ConvertToDBFlow';
import { registerEnableFlexModeCommand } from '../../../wizards/InitializeProjectWizard';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFluxSecrets, dbFlowEnvFiles, fixtureProjects, levelAValues } from '../../helpers/fixtureProjects';
import { shellDir } from '../../helpers/paths';
import { clearTestWorkspace, fakeContext, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// Level A of Convert Project to dbFlow (writes build.env/apply.env from the dbFlux configuration,
// then gen_dbflow.sh adds dbFlow as submodule, see b/createDBFlow.test.ts) and Enable FlexMode
// (moves apex/, static/ and rest/ below the app schema). Both are refused in REST (restModeGuard.test.ts).

const read = (file: string) => fs.readFileSync(path.join(testWorkspaceRoot(), file), 'utf8');
const line = (content: string, key: string) => content.split('\n').find(l => l.startsWith(`${key}=`));
const lines = (content: string, keys: string[]) => keys.map(k => line(content, k));

suite('Level A: Convert Project to dbFlow', function () {
	this.timeout(10000);

	let driver: CommandDriver;

	setup(() => {
		clearTestWorkspace();
		driver = new CommandDriver(fakeContext(), { taskProvider: ctx => new ConvertToDBFlowProvider(ctx) });
	});

	teardown(() => {
		driver.dispose();
		clearTestWorkspace();
	});

	async function convert(mode: 'SINGLE' | 'MULTI') {
		const root = testWorkspaceRoot();
		const p = fixtureProjects[mode];
		writeProjectFiles(root, Object.fromEntries(p.schemaFolders.map(f => [`db/${f}/.gitkeep`, ''])));
		const context = fakeContext(p.dbFluxState, dbFluxSecrets(root));
		const handler = await driver.register(async () => registerConvert2dbFLow(await getProjectInfos(context), 'dbFlux.convert.to.dbFlow'));
		await handler();
		return driver.waitForTasks();
	}

	test('MULTI: build.env holds the project and its schemas, apply.env the connection with the encoded password', async () => {
		const [task] = await convert('MULTI');
		const p = fixtureProjects.MULTI;

		assert.deepStrictEqual(lines(read('build.env'), ['PROJECT', 'PROJECT_MODE', 'APP_SCHEMA', 'LOGIC_SCHEMA', 'DATA_SCHEMA', 'WORKSPACE', 'BUILD_BRANCH', 'CHANGELOG_SCHEMA']), [
			'PROJECT=demo_multi', 'PROJECT_MODE=MULTI', 'APP_SCHEMA=demo_multi_app', 'LOGIC_SCHEMA=demo_multi_logic', 'DATA_SCHEMA=demo_multi_data',
			'WORKSPACE=demo_multi', 'BUILD_BRANCH=build', 'CHANGELOG_SCHEMA=demo_multi_app',
		]);
		const apply = read('apply.env');
		assert.deepStrictEqual(lines(apply, ['DB_TNS', 'DB_APP_USER', 'DB_ADMIN_USER', 'DB_ADMIN_PWD', 'DEPOT_PATH', 'STAGE', 'SQLCLI', 'CLEAR_SCHEMA_ON_INIT']), [
			`DB_TNS=${levelAValues.tns}`, `DB_APP_USER=${p.appUser}`, 'DB_ADMIN_USER=sys', 'DB_ADMIN_PWD=', 'DEPOT_PATH=_depot', 'STAGE=develop', 'SQLCLI=sqlplus', 'CLEAR_SCHEMA_ON_INIT=NO',
		]);
		assert.ok(!apply.includes(levelAValues.appPwd), apply);
		assert.strictEqual(decodePassword(line(apply, 'DB_APP_PWD')!.replace(/^DB_APP_PWD="(.*)"$/, '$1')), levelAValues.appPwd);

		assert.strictEqual(task.name, 'convert2dbFlow');
		assert.strictEqual((task.execution as vscode.ShellExecution).commandLine, path.join(shellDir, 'gen_dbflow.sh').split(path.sep).join('/'));
	});

	test('SINGLE: the empty DATA_SCHEMA and LOGIC_SCHEMA lines are removed', async () => {
		await convert('SINGLE');

		// written before the task starts, not by a later callback that could overwrite another project's file
		assert.ok(!/^(DATA|LOGIC)_SCHEMA=/m.test(read('build.env')), read('build.env'));
		assert.deepStrictEqual(lines(read('build.env'), ['PROJECT', 'PROJECT_MODE', 'APP_SCHEMA', 'WORKSPACE']),
			['PROJECT=demo', 'PROJECT_MODE=SINGLE', 'APP_SCHEMA=demo', 'WORKSPACE=demo']);
	});

	test('the converted project is a dbFlow project with the same connection', async () => {
		await convert('MULTI');
		const infos = await getProjectInfos(fakeContext());

		assert.deepStrictEqual([infos.projectMode, infos.dbAppUser, infos.dbAppPwd, infos.dbTns, infos.appSchema],
			['MULTI', fixtureProjects.MULTI.appUser, levelAValues.appPwd, levelAValues.tns, 'demo_multi_app']);
	});
});

suite('Level A: Enable FlexMode', function () {
	this.timeout(10000);

	let driver: CommandDriver;
	let answer: string;

	setup(() => {
		clearTestWorkspace();
		answer = 'Yes';
		driver = new CommandDriver(fakeContext(), {
			messageAnswer: () => answer,
			skipCommands: ['dbFlux.reloadExtension'],
		});
	});

	teardown(() => {
		driver.dispose();
		clearTestWorkspace();
	});

	const singleTree = {
		'db/demo/tables/.gitkeep': '',
		'apex/f1000/application/.gitkeep': '',
		'static/f1000/src/js/app.js': '',
		'rest/modules/api/api.module.sql': '',
	};
	const tree = (dir: string): string[] => fs.readdirSync(path.join(testWorkspaceRoot(), dir), { recursive: true, withFileTypes: true })
		.filter(d => d.isFile())
		.map(d => path.relative(testWorkspaceRoot(), path.join(d.parentPath, d.name)).split(path.sep).join('/'))
		.sort();

	// without the setContext calls of the extension, which can come at any time
	const reloads = () => driver.run.commands.filter(command => command !== 'setContext');

	async function enable(context: vscode.ExtensionContext) {
		const handler = await driver.register(async () => registerEnableFlexModeCommand(await getProjectInfos(context), context));
		await handler();
	}

	test('dbFlux: moves apex/, static/ and rest/ below the app schema, stores FLEX and reloads', async () => {
		writeProjectFiles(testWorkspaceRoot(), singleTree);
		const context = fakeContext(fixtureProjects.SINGLE.dbFluxState);
		await enable(context);
		await waitUntil(() => reloads().length > 0, () => `no reload, errors: ${driver.run.errors}`);

		assert.deepStrictEqual([...tree('apex'), ...tree('static'), ...tree('rest')], [
			'apex/demo/demo/f1000/application/.gitkeep',
			'static/demo/demo/f1000/src/js/app.js',
			'rest/demo/modules/api/api.module.sql',
		]);
		assert.strictEqual(context.workspaceState.get('dbFlux_PROJECT_MODE'), 'FLEX');
		assert.deepStrictEqual(reloads(), ['dbFlux.reloadExtension']);
	});

	test('dbFlow: writes PROJECT_MODE=FLEX into build.env', async () => {
		writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), ...singleTree });
		await enable(fakeContext());
		await waitUntil(() => reloads().length > 0, () => `no reload, errors: ${driver.run.errors}`);

		assert.strictEqual(line(read('build.env'), 'PROJECT_MODE'), 'PROJECT_MODE=FLEX');
		assert.deepStrictEqual(tree('apex'), ['apex/demo/demo/f1000/application/.gitkeep']);
	});

	test('moves plugin/ too, where a FLEX project looks for it', async () => {
		writeProjectFiles(testWorkspaceRoot(), { ...singleTree, 'plugin/f1000/de.demo.region/src/js/region.js': '' });
		await enable(fakeContext(fixtureProjects.SINGLE.dbFluxState));
		await waitUntil(() => reloads().length > 0, () => `no reload, errors: ${driver.run.errors}`);

		assert.deepStrictEqual(tree('plugin'), ['plugin/demo/demo/f1000/de.demo.region/src/js/region.js']);
		assert.deepStrictEqual(fs.readdirSync(testWorkspaceRoot()).sort(), ['apex', 'db', 'plugin', 'rest', 'static']);
	});

	test('a project without rest/ still moves apex/ and static/', async () => {
		const withoutRest = Object.fromEntries(Object.entries(singleTree).filter(([file]) => !file.startsWith('rest/')));
		writeProjectFiles(testWorkspaceRoot(), withoutRest);
		const context = fakeContext(fixtureProjects.SINGLE.dbFluxState);
		await enable(context);
		await waitUntil(() => reloads().length > 0, () => `no reload, folders: ${fs.readdirSync(testWorkspaceRoot())}`);

		assert.deepStrictEqual(fs.readdirSync(testWorkspaceRoot()).sort(), ['apex', 'db', 'rest', 'static']);
		assert.deepStrictEqual([...tree('apex'), ...tree('static')], ['apex/demo/demo/f1000/application/.gitkeep', 'static/demo/demo/f1000/src/js/app.js']);
		assert.strictEqual(context.workspaceState.get('dbFlux_PROJECT_MODE'), 'FLEX');
	});

	test('"No" changes nothing', async () => {
		answer = 'No';
		writeProjectFiles(testWorkspaceRoot(), singleTree);
		const context = fakeContext(fixtureProjects.SINGLE.dbFluxState);
		await enable(context);
		await new Promise(resolve => setTimeout(resolve, 50));

		assert.deepStrictEqual(tree('apex'), ['apex/f1000/application/.gitkeep']);
		assert.strictEqual(context.workspaceState.get('dbFlux_PROJECT_MODE'), 'SINGLE');
		assert.deepStrictEqual(reloads(), []);
	});

	test('a FLEX project is told FlexMode is already set', async () => {
		writeProjectFiles(testWorkspaceRoot(), Object.fromEntries(fixtureProjects.FLEX.schemaFolders.map(f => [`db/${f}/.gitkeep`, ''])));
		await enable(fakeContext(fixtureProjects.FLEX.dbFluxState));

		assert.deepStrictEqual(driver.run.errors, ['dbFlux: FlexMode allready set!']);
		assert.deepStrictEqual(driver.run.infos, []);
	});
});
