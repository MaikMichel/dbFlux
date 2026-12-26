import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { initializeDBFlowProjectWizard } from '../../../wizards/InitializeDBFlowProjectWizard';
import { initializeProjectWizard } from '../../../wizards/InitializeProjectWizard';
import { CommandDriver } from '../../helpers/commandDriver';
import { IFakeDbFlowRelease, installScript, startFakeDbFlowRelease } from '../../helpers/dbFlowScripts';
import { FakeWebviews } from '../../helpers/fakeWebview';
import { levelAValues } from '../../helpers/fixtureProjects';
import { stubQuickInputs } from '../../helpers/quickInputs';
import { clearTestWorkspace, fakeContext, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A: the REST steps of both initialization wizards ask for the credentials of the chosen mode (#30).

suite('Level A: REST steps of the initialization wizards (#30)', function () {
	this.timeout(10000);

	let webviews: FakeWebviews;
	let driver: CommandDriver;
	let inputs: ReturnType<typeof stubQuickInputs>;
	let release: IFakeDbFlowRelease;
	let releaseStatus: number;

	setup(async () => {
		clearTestWorkspace();
		webviews = new FakeWebviews();
		driver = new CommandDriver(fakeContext(), { skipCommands: ['dbFlux.showRESTCompileGuide', 'dbFlux.reloadExtension'] });
		releaseStatus = 200;
		release = await startFakeDbFlowRelease(response => { response.statusCode = releaseStatus; response.end(installScript()); });
	});

	teardown(async () => {
		await release.dispose();
		inputs.dispose();
		driver.dispose();
		webviews.dispose();
		clearTestWorkspace();
	});

	const answers: Record<string, string> = {
		'Choose a Name': 'demo', 'Enter REST target workspace': 'demo', 'Enter REST target app schema': 'DEMO', 'Enter REST URL prefix': 'https://ords.example/ords',
		'Enter REST OAuth Basic B64': levelAValues.restBasicB64, 'Enter the client token': levelAValues.restClientToken,
	};

	// answers the steps; picks REST and the wanted mode, otherwise the preselected answer
	function answer(mode: 'OAuth' | 'Client token only') {
		inputs = stubQuickInputs({
			quickPick: items => items.find(item => item.label === 'REST' || item.label === mode) ?? items[0],
			inputBox: ({ prompt, value }) => Object.entries(answers).find(([start]) => prompt?.startsWith(start))?.[1] ?? value,
		});
	}
	const asked = (prompt: string) => inputs.run.shown.some(s => s.prompt?.startsWith(prompt));

	test('dbFlow, OAuth: asks for the Basic B64 and the client token', async () => {
		answer('OAuth');
		const state = await initializeDBFlowProjectWizard();

		assert.deepStrictEqual([state.restUsesOauth, state.restOauthBasicB64, state.restClientToken], ['TRUE', levelAValues.restBasicB64, levelAValues.restClientToken]);
	});

	test('dbFlow: a new project gets both URLs built from the prefix and the workspace', async () => {
		answer('OAuth');
		const state = await initializeDBFlowProjectWizard();

		assert.deepStrictEqual([state.restSqlUrl, state.restOauthTokenUrl], ['https://ords.example/ords/demo/dbflow/deploy', 'https://ords.example/ords/demo/oauth/token']);
	});

	test('dbFlow: the URLs of an existing apply.env are kept when their prefix is confirmed', async () => {
		const urls = ['https://old.example/ords/myalias/dbflow/deploy', 'https://old.example/ords/oauth/token'];
		writeProjectFiles(testWorkspaceRoot(), { 'apply.env': `CONN_MODE=REST\nREST_WORKSPACE=DEMO\nREST_SQL_URL=${urls[0]}\nREST_OAUTH_TOKEN_URL=${urls[1]}\n` });
		inputs = stubQuickInputs({
			quickPick: items => items.find(item => item.label === 'REST') ?? items[0],
			inputBox: ({ prompt, value }) => (/^Enter/.test(prompt ?? '') && value) || Object.entries(answers).find(([start]) => prompt?.startsWith(start))?.[1] || '',
		});
		const state = await initializeDBFlowProjectWizard();

		assert.strictEqual(state.restUrlPrefix, 'https://old.example/ords');
		assert.deepStrictEqual([state.restSqlUrl, state.restOauthTokenUrl], urls);
	});

	test('dbFlow, token only: asks for the client token, not for the Basic B64', async () => {
		answer('Client token only');
		const state = await initializeDBFlowProjectWizard();

		assert.deepStrictEqual([state.restUsesOauth, state.restOauthBasicB64, state.restClientToken], ['FALSE', undefined, levelAValues.restClientToken]);
		assert.ok(!asked('Enter REST OAuth Basic B64'));
	});

	for (const [mode, usesOauth] of [['OAuth', 'TRUE'], ['Client token only', 'FALSE']] as const) {
		test(`dbFlux, ${mode}: stores the mode, and its credentials as secrets`, async () => {
			answer(mode);
			const secrets: Record<string, string> = {};
			const context = fakeContext({}, secrets);
			await initializeProjectWizard(context);

			const root = testWorkspaceRoot();
			assert.strictEqual(context.workspaceState.get('dbFlux_REST_USES_OAUTH'), usesOauth);
			assert.deepStrictEqual(['dbFlux_REST_SQL_URL', 'dbFlux_REST_OAUTH_TOKEN_URL'].map(key => context.workspaceState.get(key)),
				['https://ords.example/ords/demo/dbflow/deploy', 'https://ords.example/ords/demo/oauth/token']);
			assert.deepStrictEqual(secrets, {
				...(mode === 'OAuth' ? { [`${root}|dbFlux_REST_OAUTH_BASIC_B64`]: levelAValues.restBasicB64 } : {}),
				[`${root}|dbFlux_REST_CLIENT_TOKEN`]: levelAValues.restClientToken,
			});
			assert.strictEqual(asked('Enter REST OAuth Basic B64'), mode === 'OAuth');

			const script = mode === 'OAuth' ? 'install.sql' : 'install_no_oauth.sql';
			assert.deepStrictEqual(release.requested.map(url => path.basename(url)), [script]);
			assert.deepStrictEqual(fs.readdirSync(path.join(root, 'db', '_setup', 'rest-compile')), [script]);
			const summary = webviews.single().html();
			assert.ok(summary.includes(script) && summary.includes('REST_CLIENT_TOKEN'), summary);
			assert.strictEqual(summary.includes('REST_OAUTH_BASIC_B64'), mode === 'OAuth');
		});
	}

	test('dbFlux: the URLs are built from the ORDS alias, by default the lowercase app schema, and offered again', async () => {
		const urls = (context: ReturnType<typeof fakeContext>) => ['dbFlux_REST_SQL_URL', 'dbFlux_REST_OAUTH_TOKEN_URL'].map(key => context.workspaceState.get(key));
		const offered = (prompt: string) => inputs.run.shown.find(s => s.prompt?.startsWith(prompt))?.value;
		const own = { ...answers };
		const context = fakeContext({}, {});
		try {
			Object.assign(answers, { 'Enter REST target workspace': 'other_ws', 'Enter REST target app schema': 'DEMO_APP' });
			answer('OAuth');
			await initializeProjectWizard(context);
			assert.deepStrictEqual(urls(context), ['https://ords.example/ords/demo_app/dbflow/deploy', 'https://ords.example/ords/demo_app/oauth/token']);

			inputs.dispose();
			answers['Enter ORDS alias'] = 'myalias';
			answer('OAuth');
			await initializeProjectWizard(context);
			assert.deepStrictEqual(['Enter REST URL prefix', 'Enter ORDS alias'].map(offered), ['https://ords.example/ords', 'demo_app']);
			assert.deepStrictEqual(urls(context), ['https://ords.example/ords/myalias/dbflow/deploy', 'https://ords.example/ords/myalias/oauth/token']);
			assert.strictEqual(context.workspaceState.get('dbFlux_REST_WORKSPACE'), 'other_ws');
		} finally {
			delete answers['Enter ORDS alias'];
			Object.assign(answers, own);
		}
	});

	test('dbFlux: a failed download of the install script is reported and leaves no file', async () => {
		releaseStatus = 404;
		answer('OAuth');
		await initializeProjectWizard(fakeContext());

		assert.match(driver.run.warnings.join(), /Could not save install\.sql.*HTTP 404/);
		assert.deepStrictEqual(fs.readdirSync(path.join(testWorkspaceRoot(), 'db', '_setup', 'rest-compile')), []);
		assert.ok(webviews.single().html().includes('could not be downloaded automatically'));
	});
});
