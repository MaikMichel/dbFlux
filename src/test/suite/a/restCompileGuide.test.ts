import * as assert from 'assert';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { registerShowRESTCompileGuide } from '../../../provider/RESTCompileGuideProvider';
import { CommandDriver } from '../../helpers/commandDriver';
import { IFakeDbFlowRelease, installScript, startFakeDbFlowRelease } from '../../helpers/dbFlowScripts';
import { FakeWebviews, IFakeWebviewPanel } from '../../helpers/fakeWebview';
import { clearTestWorkspace, closeAllEditors, fakeContext, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A of Show REST Compile Installation Guide: a webview, offered in every mode and outside a project.
// The install script comes from the project's .dbFlow submodule, or from the pinned dbFlow release on GitHub
// (here a local server) when there is none.

const releaseUrl = 'https://raw.githubusercontent.com/MaikMichel/dbFlow/refs/tags/4.0.0/scripts/setup/rest_compile';
const refreshCommand = '.dbFlow/setup.sh --refresh-rest-setup';
const tokenOnly = 'CONN_MODE=REST\nREST_USES_OAUTH=FALSE\n';

suite('Level A: Show REST Compile Installation Guide', function () {
	this.timeout(10000);

	let webviews: FakeWebviews;
	let driver: CommandDriver;
	let release: IFakeDbFlowRelease | undefined;
	let saveDir: string;
	let saveTo: string | undefined;
	let saveDialogs: (string | undefined)[];
	const originalSaveDialog = vscode.window.showSaveDialog;

	function useContext(workspaceState: Record<string, unknown> = {}) {
		driver?.dispose();
		driver = new CommandDriver(fakeContext(workspaceState), { skipCommands: ['revealFileInOS'] });
	}

	setup(() => {
		clearTestWorkspace();
		webviews = new FakeWebviews();
		useContext();
		saveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-guide-'));
		saveTo = undefined;
		saveDialogs = [];
		(vscode.window as any).showSaveDialog = async (options?: vscode.SaveDialogOptions) => {
			saveDialogs.push(options?.defaultUri && path.basename(options.defaultUri.fsPath));
			return saveTo && vscode.Uri.file(saveTo);
		};
	});

	teardown(async () => {
		(vscode.window as any).showSaveDialog = originalSaveDialog;
		webviews.dispose();
		driver.dispose();
		await release?.dispose();
		release = undefined;
		fs.rmSync(saveDir, { recursive: true, force: true });
		clearTestWorkspace();
	});

	async function openGuide(files: Record<string, string> = {}): Promise<IFakeWebviewPanel> {
		writeProjectFiles(testWorkspaceRoot(), files);
		await (await driver.register(context => registerShowRESTCompileGuide('dbFlux.showRESTCompileGuide', context)))();
		return webviews.single();
	}

	test('opens the guide once, a second call reveals it', async () => {
		const handler = await driver.register(context => registerShowRESTCompileGuide('dbFlux.showRESTCompileGuide', context));
		await handler();
		await handler();

		const panel = webviews.single();
		assert.strictEqual(panel.title, 'Install REST Compile Feature');
		assert.strictEqual(panel.reveals, 1);
		assert.ok(panel.html().includes('<title>Install REST Compile Feature</title>'));
	});

	suite('without .dbFlow', () => {
		const modes: [string, Record<string, string>, Record<string, unknown>, string][] = [
			['no project', {}, {}, 'install.sql'],
			['dbFlow project with OAuth', { 'build.env': 'PROJECT=demo\n', 'apply.env': 'CONN_MODE=REST\n' }, {}, 'install.sql'],
			['token-only dbFlow project', { 'build.env': 'PROJECT=demo\n', 'apply.env': tokenOnly }, {}, 'install_no_oauth.sql'],
			['token-only dbFlux project', {}, { dbFlux_mode: 'dbFlux', dbFlux_CONN_MODE: 'REST', dbFlux_REST_USES_OAUTH: 'FALSE' }, 'install_no_oauth.sql'],
		];
		for (const [name, files, state, script] of modes) {
			test(`${name}: offers ${script} first and saves it from the pinned release`, async () => {
				useContext(state);
				release = await startFakeDbFlowRelease(response => response.end(installScript()));
				saveTo = path.join(saveDir, 'picked.sql');
				const panel = await openGuide(files);
				const [offered] = [...panel.html().matchAll(/data-command="save" data-script="([^"]+)"/g)].map(m => m[1]);
				assert.strictEqual(offered, script);

				await panel.send({ command: 'save', script: offered });
				assert.deepStrictEqual(release.requested, [`${releaseUrl}/${script}`]);
				assert.deepStrictEqual(saveDialogs, [script]);
				assert.strictEqual(fs.readFileSync(saveTo, 'utf8'), installScript());
				assert.deepStrictEqual(driver.run.infos, [`dbFlux: Script saved to: ${saveTo}`]);
			});
		}

		test('the script of the other mode is offered too', async () => {
			const panel = await openGuide();
			assert.ok(panel.html().includes('data-command="save" data-script="install_no_oauth.sql"'));
		});

		test('cancelling the save dialog downloads nothing', async () => {
			release = await startFakeDbFlowRelease(response => response.end(installScript()));
			await (await openGuide()).send({ command: 'save', script: 'install.sql' });

			assert.strictEqual(saveDialogs.length, 1);
			assert.deepStrictEqual([release.requested, driver.run.infos, driver.run.errors], [[], [], []]);
		});

		const failures: [string, (response: http.ServerResponse) => void, RegExp][] = [
			['404', r => { r.statusCode = 404; r.end('404: Not Found'); }, /install\.sql of dbFlow 4\.0\.0 was not found \(HTTP 404.*refs\/tags\/4\.0\.0/],
			['500', r => { r.statusCode = 500; r.end('oops'); }, /HTTP 500/],
			['an empty answer', r => r.end(), /not a rest_compile install script/],
			['a page that is no install script', r => r.end('<html>Sign in</html>'), /not a rest_compile install script/],
			['a script with a level that is too low', r => r.end(installScript({ apiLevel: 3 })), /api_level 3/],
			['an answer that breaks off', r => { r.writeHead(200, { 'Content-Length': 100000 }); r.write(installScript(), () => r.destroy()); }, /Could not save install\.sql/],
		];
		for (const [name, answer, message] of failures) {
			test(`${name}: an error, and no file is written or changed`, async () => {
				release = await startFakeDbFlowRelease(answer);
				const panel = await openGuide();

				saveTo = path.join(saveDir, 'new.sql');
				await panel.send({ command: 'save', script: 'install.sql' });
				assert.deepStrictEqual(fs.readdirSync(saveDir), []);

				saveTo = path.join(saveDir, 'existing.sql');
				fs.writeFileSync(saveTo, 'my file');
				await panel.send({ command: 'save', script: 'install.sql' });
				assert.deepStrictEqual(fs.readdirSync(saveDir), ['existing.sql']);
				assert.strictEqual(fs.readFileSync(saveTo, 'utf8'), 'my file');

				assert.deepStrictEqual(driver.run.infos, []);
				assert.strictEqual(driver.run.errors.length, 2);
				assert.match(driver.run.errors[0], message);
			});
		}
	});

	suite('with .dbFlow', () => {
		const submodule = (script: string) => `.dbFlow/scripts/setup/rest_compile/${script}`;
		const copy = (script: string) => `db/_setup/rest_compile/${script}`;
		const project = { 'build.env': 'PROJECT=demo\n', 'apply.env': 'CONN_MODE=REST\n', [submodule('install.sql')]: installScript(), [submodule('install_no_oauth.sql')]: installScript() };

		// what the guide offers: its buttons, and whether it names a command to run first
		function offers(html: string) {
			return {
				buttons: [...html.matchAll(/data-command="([^"]+)" data-script="([^"]+)"/g)].map(m => `${m[1]} ${m[2]}`),
				refresh: html.includes(refreshCommand),
				submoduleUpdate: html.includes('git submodule update'),
			};
		}

		for (const [name, applyEnv, script, other] of [
			['OAuth', 'CONN_MODE=REST\n', 'install.sql', 'install_no_oauth.sql'],
			['token only', tokenOnly, 'install_no_oauth.sql', 'install.sql'],
		]) {
			test(`${name}: points at the copy of ${script} and downloads nothing`, async () => {
				release = await startFakeDbFlowRelease(response => response.end(installScript()));
				const panel = await openGuide({ ...project, 'apply.env': applyEnv, [copy(script)]: installScript() });

				assert.ok(panel.html().includes(copy(script)));
				assert.deepStrictEqual(offers(panel.html()), { buttons: [`reveal ${script}`, `open ${script}`, `save ${other}`], refresh: false, submoduleUpdate: false });

				await panel.send({ command: 'reveal', script });
				assert.deepStrictEqual(driver.run.commands, ['revealFileInOS']);
				await panel.send({ command: 'open', script });
				assert.strictEqual(vscode.window.activeTextEditor?.document.uri.fsPath, path.join(testWorkspaceRoot(), copy(script)));
				await closeAllEditors();
				assert.deepStrictEqual([release.requested, driver.run.errors], [[], []]);
			});
		}

		test('the script of the other mode is saved from the submodule', async () => {
			release = await startFakeDbFlowRelease(response => response.end('from GitHub'));
			const fromSubmodule = installScript({ version: '4.2.0', apiLevel: 5 });
			const panel = await openGuide({ ...project, [submodule('install_no_oauth.sql')]: fromSubmodule });
			saveTo = path.join(saveDir, 'other.sql');
			await panel.send({ command: 'save', script: 'install_no_oauth.sql' });

			assert.strictEqual(fs.readFileSync(saveTo, 'utf8'), fromSubmodule);
			assert.deepStrictEqual(release.requested, []);
		});

		test('the copy has another version: shows the refresh command and both versions', async () => {
			const panel = await openGuide({ ...project, [submodule('install.sql')]: installScript({ version: '4.1.0' }), [copy('install.sql')]: installScript() });

			assert.deepStrictEqual(offers(panel.html()), { buttons: ['reveal install.sql', 'open install.sql', 'save install_no_oauth.sql'], refresh: true, submoduleUpdate: false });
			assert.ok(panel.html().includes('4.1.0') && panel.html().includes('4.0.0'));
		});

		for (const [name, files, text] of [
			['no copy', {}, 'does not exist yet'],
			['the copy of the other mode', { [copy('install_no_oauth.sql')]: installScript() }, 'install_no_oauth.sql</code>, the script of the other mode'],
		] as const) {
			test(`${name}: shows the refresh command, there is nothing to open`, async () => {
				const panel = await openGuide({ ...project, ...files });

				assert.deepStrictEqual(offers(panel.html()), { buttons: ['save install_no_oauth.sql'], refresh: true, submoduleUpdate: false });
				assert.ok(panel.html().includes(text), panel.html());
			});
		}

		for (const [name, files, text] of [
			['a level below the minimum', { [submodule('install.sql')]: installScript({ apiLevel: 3, version: '1.2.0' }) }, 'api_level</code> 3'],
			['a script without a level', { [submodule('install.sql')]: 'prompt something else\n' }, 'cannot be read'],
			['no script (submodule not checked out)', { '.dbFlow/.git': 'gitdir: ../.git/modules/.dbFlow\n' }, 'cannot be read'],
		] as const) {
			test(`${name}: asks for a submodule update and offers no script`, async () => {
				release = await startFakeDbFlowRelease(response => response.end(installScript()));
				const panel = await openGuide({ 'build.env': 'PROJECT=demo\n', ...files, [copy('install.sql')]: installScript() });

				assert.deepStrictEqual(offers(panel.html()), { buttons: [], refresh: true, submoduleUpdate: true });
				assert.ok(panel.html().includes(text), panel.html());

				// a page that is still open from before
				saveTo = path.join(saveDir, 'old.sql');
				await panel.send({ command: 'save', script: 'install.sql' });
				assert.match(driver.run.errors[0], /update the dbFlow submodule/i);
				assert.deepStrictEqual([release.requested, fs.readdirSync(saveDir)], [[], []]);
			});
		}

		test('calling the command again shows the refreshed copy', async () => {
			const panel = await openGuide(project);
			assert.ok(offers(panel.html()).refresh);
			await openGuide({ [copy('install.sql')]: installScript() });
			assert.ok(!offers(panel.html()).refresh);
		});
	});

	test('the text follows the client contract', async () => {
		const text = (await openGuide()).html().replace(/<style>.*<\/style>/s, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

		assert.match(text, /api_level 4 or higher.*every REST command, compiling a single file included/);
		assert.match(text, /REST_CLIENT_TOKEN.*printed only on the first install/);
		assert.match(text, /rest_compile_logs.*recreated empty/);
		assert.match(text, /install\.sql.*REST_USES_OAUTH=TRUE.*install_no_oauth\.sql.*REST_USES_OAUTH=FALSE/);
		assert.doesNotMatch(text, /1\.1/);
	});
});
