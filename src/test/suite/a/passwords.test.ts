import * as assert from 'assert';

import { getProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerSetSchemaPassword } from '../../../provider/SetSchemaPassword';
import { CompileTaskStore, setAdminPassword, setAppPassword } from '../../../stores/CompileTaskStore';
import { registerResetPasswordCommand } from '../../../wizards/InitializeProjectWizard';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFlowEnvFiles, fixtureProjects, levelAValues } from '../../helpers/fixtureProjects';
import { extensionManifest } from '../../helpers/manifest';
import { clearTestWorkspace, fakeContext, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A of Set Schema Password (secret dbFlux_[SCHEMA]_PWD, MULTI/FLEX only) and Reset password
// (the passwords cached in CompileTaskStore). How a stored schema password changes the connection
// user is covered by connectionUser.test.ts.

const flex = fixtureProjects.FLEX;
const schemaFolderFiles = Object.fromEntries(flex.schemaFolders.map(f => [`db/${f}/.gitkeep`, '']));

suite('Level A: Set Schema Password', function () {
	this.timeout(10000);

	let picks: unknown[][];
	let prompts: string[];
	let password: string | undefined;
	let driver: CommandDriver;

	setup(() => {
		clearTestWorkspace();
		picks = [];
		prompts = [];
		password = 'schema pwd';
		driver = new CommandDriver(fakeContext(), {
			quickPick: items => { picks.push(items); return '01_demo_flex_data'; },
			inputBox: options => { prompts.push(options?.prompt ?? ''); return password; },
		});
	});

	teardown(() => {
		driver.dispose();
		clearTestWorkspace();
	});

	const secretKey = (schema: string) => `${testWorkspaceRoot()}|dbFlux_${schema}_PWD`;

	async function setPassword(state: Record<string, unknown>, files: Record<string, string>, secrets: Record<string, string> = {}) {
		writeProjectFiles(testWorkspaceRoot(), { ...files, ...schemaFolderFiles });
		const context = fakeContext(state, secrets);
		const handler = await driver.register(async () => registerSetSchemaPassword(await getProjectInfos(context), context));
		await handler();
		return context;
	}

	test('dbFlux: offers the schema folders and stores the password of the schema without its number as secret', async () => {
		const secrets: Record<string, string> = {};
		const context = await setPassword(flex.dbFluxState, {}, secrets);

		assert.deepStrictEqual(picks, [flex.schemaFolders]);
		assert.deepStrictEqual(prompts, [`dbFlux: Enter Password for connection demo_flex_data@${levelAValues.tns} - Leave blank to unset password `]);
		assert.deepStrictEqual(secrets, { [secretKey('demo_flex_data')]: 'schema pwd' });
		assert.strictEqual(context.workspaceState.get('dbFlux_demo_flex_data_PWD'), 'secret', 'only a marker, never the password');

		const infos = await getProjectInfos(context);
		assert.deepStrictEqual(infos.dbPasses, { dbFlux_demo_flex_data_PWD: 'schema pwd' });
	});

	test('dbFlow: the password goes to the secrets as well, apply.env is not touched', async () => {
		const secrets: Record<string, string> = {};
		await setPassword({}, dbFlowEnvFiles('FLEX'), secrets);

		assert.deepStrictEqual(secrets, { [secretKey('demo_flex_data')]: 'schema pwd' });
	});

	test('a blank password unsets the stored one', async () => {
		password = '';
		const secrets = { [secretKey('demo_flex_data')]: 'old' };
		const context = await setPassword({ ...flex.dbFluxState, dbFlux_demo_flex_data_PWD: 'secret' }, {}, secrets);

		assert.deepStrictEqual(secrets, {});
		assert.strictEqual(context.workspaceState.get('dbFlux_demo_flex_data_PWD'), undefined);
	});

	test('cancelling the input box changes nothing', async () => {
		password = undefined;
		const secrets = { [secretKey('demo_flex_data')]: 'old' };
		const context = await setPassword({ ...flex.dbFluxState, dbFlux_demo_flex_data_PWD: 'secret' }, {}, secrets);

		assert.deepStrictEqual(secrets, { [secretKey('demo_flex_data')]: 'old' });
		assert.strictEqual(context.workspaceState.get('dbFlux_demo_flex_data_PWD'), 'secret');
	});

});

suite('Level A: Reset password', () => {
	let prompts: string[];
	let entered: string;
	let driver: CommandDriver;

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		prompts = [];
	});

	teardown(() => {
		driver.dispose();
		resetCompileTaskStore();
		clearTestWorkspace();
	});

	const single = fixtureProjects.SINGLE;
	const store = () => CompileTaskStore.getInstance();
	const secretKey = (name: string) => `${testWorkspaceRoot()}|${name}`;

	async function project(mode: 'dbFlux' | 'dbFlow', secrets: Record<string, string> = {}) {
		const files = mode === 'dbFlow' ? dbFlowEnvFiles('SINGLE') : {};
		if (files['apply.env']) {
			files['apply.env'] = files['apply.env'].replace(/^DB_APP_PWD=.*\n/m, '');
		}
		writeProjectFiles(testWorkspaceRoot(), files);
		const context = fakeContext(mode === 'dbFlux' ? single.dbFluxState : {}, secrets);
		driver = new CommandDriver(context, { inputBox: options => { prompts.push(options?.prompt ?? ''); return entered; } });
		return { infos: await getProjectInfos(context), reset: await driver.register(() => registerResetPasswordCommand()) };
	}

	for (const mode of ['dbFlux', 'dbFlow'] as const) {
		test(`${mode}: a mistyped password is kept for the session until it is reset, then dbFlux asks again (#89)`, async () => {
			const { infos, reset } = await project(mode);
			entered = 'mistyped';
			await setAppPassword(infos);
			await setAdminPassword(infos);
			assert.strictEqual(prompts.length, 2);

			entered = 'correct';
			await setAppPassword(infos);
			await setAdminPassword(infos);
			assert.strictEqual(prompts.length, 2, 'no way to correct it without the command');
			assert.deepStrictEqual([store().appPwd, store().adminPwd], ['mistyped', 'mistyped']);

			await reset();
			assert.deepStrictEqual(driver.run.warnings, []);
			assert.deepStrictEqual([store().appPwd, store().adminPwd], [undefined, undefined]);

			await setAppPassword(infos);
			await setAdminPassword(infos);
			assert.strictEqual(prompts.length, 4);
			assert.deepStrictEqual([store().appPwd, store().adminPwd], ['correct', 'correct']);
		});
	}

	test('dbFlux: saved passwords stay and are used again without a prompt', async () => {
		const secrets = { [secretKey('dbFlux_DB_APP_PWD')]: levelAValues.appPwd, [secretKey('dbFlux_demo_PWD')]: 'schema pwd' };
		const before = { ...secrets };
		const { infos, reset } = await project('dbFlux', secrets);
		await setAppPassword(infos);
		await reset();

		assert.deepStrictEqual(driver.run.warnings, []);
		assert.strictEqual(store().appPwd, undefined);
		assert.deepStrictEqual(secrets, before);
		await setAppPassword(infos);
		assert.strictEqual(store().appPwd, levelAValues.appPwd);
		assert.deepStrictEqual(prompts, []);
	});

	test('is offered in every configured project', () => {
		const command = extensionManifest().contributes.commands.find((c: any) => c.command === 'dbFlux.resetPassword');
		assert.strictEqual(command.enablement, 'inDbFlowProject');
	});
});
