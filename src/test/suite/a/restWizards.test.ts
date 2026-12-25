import * as assert from 'assert';

import * as installGuide from '../../../provider/RESTCompileGuideProvider';
import { initializeDBFlowProjectWizard } from '../../../wizards/InitializeDBFlowProjectWizard';
import { initializeProjectWizard } from '../../../wizards/InitializeProjectWizard';
import { CommandDriver } from '../../helpers/commandDriver';
import { FakeWebviews } from '../../helpers/fakeWebview';
import { levelAValues } from '../../helpers/fixtureProjects';
import { stubQuickInputs } from '../../helpers/quickInputs';
import { clearTestWorkspace, fakeContext, testWorkspaceRoot } from '../../helpers/testProject';

// Level A: the REST steps of both initialization wizards ask for the credentials of the chosen mode (#30).

suite('Level A: REST steps of the initialization wizards (#30)', function () {
	this.timeout(10000);

	let webviews: FakeWebviews;
	let driver: CommandDriver;
	let inputs: ReturnType<typeof stubQuickInputs>;
	const downloadFile = installGuide.downloadFile;

	setup(() => {
		clearTestWorkspace();
		webviews = new FakeWebviews();
		driver = new CommandDriver(fakeContext(), { skipCommands: ['dbFlux.showRESTCompileGuide', 'dbFlux.reloadExtension'] });
		(installGuide as any).downloadFile = async () => { throw new Error('offline'); };
	});

	teardown(() => {
		(installGuide as any).downloadFile = downloadFile;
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
			assert.deepStrictEqual(secrets, {
				...(mode === 'OAuth' ? { [`${root}|dbFlux_REST_OAUTH_BASIC_B64`]: levelAValues.restBasicB64 } : {}),
				[`${root}|dbFlux_REST_CLIENT_TOKEN`]: levelAValues.restClientToken,
			});
			assert.strictEqual(asked('Enter REST OAuth Basic B64'), mode === 'OAuth');
		});
	}
});
