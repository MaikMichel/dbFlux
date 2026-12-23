import * as assert from 'assert';

import { getProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerSetSchemaPassword } from '../../../provider/SetSchemaPassword';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { registerResetPasswordCommand } from '../../../wizards/InitializeProjectWizard';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFlowEnvFiles, fixtureProjects, levelAValues } from '../../helpers/fixtureProjects';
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

	test('cancelling the input box unsets the password as well', async () => {
		password = undefined;
		const secrets = { [secretKey('demo_flex_data')]: 'old' };
		await setPassword({ ...flex.dbFluxState, dbFlux_demo_flex_data_PWD: 'secret' }, {}, secrets);

		assert.deepStrictEqual(secrets, {});
	});
});

suite('Level A: Reset password', () => {
	teardown(() => resetCompileTaskStore());

	test('forgets the app and admin passwords entered in this session', async () => {
		const driver = new CommandDriver(fakeContext());
		try {
			const store = CompileTaskStore.getInstance();
			store.appPwd = levelAValues.appPwd;
			store.adminPwd = levelAValues.adminPwd;
			const handler = await driver.register(ctx => registerResetPasswordCommand(ctx));
			await handler();

			assert.strictEqual(store.appPwd, undefined);
			assert.strictEqual(store.adminPwd, undefined);
		} finally {
			driver.dispose();
		}
	});
});
