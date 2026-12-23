import * as assert from 'assert';
import * as vscode from 'vscode';

import { registerShowRESTCompileGuide } from '../../../provider/RESTCompileGuideProvider';
import { CommandDriver } from '../../helpers/commandDriver';
import { FakeWebviews } from '../../helpers/fakeWebview';
import { fakeContext } from '../../helpers/testProject';

// Level A of Show REST Compile Installation Guide: a webview, offered in every mode and outside a project.
// Its download button saves dbFlow's install.sql from GitHub; the download itself is not run here.

suite('Level A: Show REST Compile Installation Guide', function () {
	this.timeout(10000);

	let webviews: FakeWebviews;
	let driver: CommandDriver;
	let saveDialogs: number;
	const originalSaveDialog = vscode.window.showSaveDialog;

	setup(() => {
		webviews = new FakeWebviews();
		driver = new CommandDriver(fakeContext());
		saveDialogs = 0;
		(vscode.window as any).showSaveDialog = async () => { saveDialogs++; return undefined; };
	});

	teardown(() => {
		(vscode.window as any).showSaveDialog = originalSaveDialog;
		webviews.dispose();
		driver.dispose();
	});

	test('opens the guide once, a second call reveals it', async () => {
		const handler = await driver.register(() => registerShowRESTCompileGuide('dbFlux.showRESTCompileGuide'));
		await handler();
		await handler();

		const panel = webviews.single();
		assert.strictEqual(panel.title, 'Install REST Compile Feature');
		assert.strictEqual(panel.reveals, 1);
		assert.ok(panel.html().includes('<title>Install REST Compile Feature</title>'));
	});

	test('the download button asks where to save; cancelling downloads nothing', async () => {
		const handler = await driver.register(() => registerShowRESTCompileGuide('dbFlux.showRESTCompileGuide'));
		await handler();
		await webviews.single().send({ command: 'download' });

		assert.strictEqual(saveDialogs, 1);
		assert.deepStrictEqual([driver.run.infos, driver.run.errors], [[], []]);
	});
});
