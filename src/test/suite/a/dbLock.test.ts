import * as assert from 'assert';
import * as http from 'http';
import { AddressInfo } from 'net';
import { homedir } from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { ConfigurationManager } from '../../../helper/ConfigurationManager';
import { getProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerCompileFileCommand } from '../../../provider/CompileTaskProvider';
import { registerLockCurrentFileCommand, registerRefreshLockedFiles, registerUnLockCurrentFileCommand, ViewFileDecorationProvider } from '../../../provider/ViewFileDecorationProvider';
import { DBLockTreeView } from '../../../ui/DBLockTreeView';
import { CommandDriver } from '../../helpers/commandDriver';
import { extensionManifest } from '../../helpers/manifest';
import { dbFlowSqlnetSingle, packageSpecPath } from '../../helpers/fixtureProjects';
import {
	clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, waitUntil, writeProjectFiles,
} from '../../helpers/testProject';

// #45: the dbLock commands against a stub of the dbLock REST service (dbFlux.dbLock.* settings).
// The service is independent of the connection mode: /dblock/v1/file/<project>?filename=<file> (POST lock, DELETE unlock,
// GET state of one file) and /dblock/v1/files/<project> (GET all locks of the project).

interface IStubRequest { method: string, url: string, headers: http.IncomingHttpHeaders }
interface IStubAnswer { status?: number, body: unknown }

// a dbLock service on localhost; answer() decides the response to each request
class DBLockStub {
	readonly requests: IStubRequest[] = [];
	answer: (request: IStubRequest) => IStubAnswer = () => ({ body: { items: [] } });
	private readonly server = http.createServer((req, res) => {
		const request = { method: req.method!, url: req.url!, headers: req.headers };
		this.requests.push(request);
		const { status, body } = this.answer(request);
		res.writeHead(status ?? 200, { 'Content-Type': 'application/json' });
		res.end(JSON.stringify(body));
	});

	async start(): Promise<string> {
		await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve));
		return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/ords/dblock/`;
	}

	async stop(): Promise<void> {
		await new Promise<void>(resolve => this.server.close(() => resolve()));
	}

	// the requests without the ones the tree / decoration refresh sends
	of(method: string): IStubRequest[] {
		return this.requests.filter(r => r.method === method);
	}
}

const filePath = '/ords/dblock/dblock/v1/file/demo?filename=' + encodeURIComponent(packageSpecPath);
const filesPath = '/ords/dblock/dblock/v1/files/demo';
// the user name the decorations and the compile check compare with
const osUser = process.env.username ? process.env.username : path.basename(homedir());

async function setDBLockSettings(url: string | undefined, token: string | undefined): Promise<void> {
	const config = vscode.workspace.getConfiguration('dbFlux');
	await config.update('dbLock.RestAPIUrl', url, vscode.ConfigurationTarget.Global);
	await config.update('dbLock.RestAPIToken', token, vscode.ConfigurationTarget.Global);
}

suite('dbLock', () => {
	const stub = new DBLockStub();
	let url: string;
	let context: vscode.ExtensionContext;
	let decoProvider: ViewFileDecorationProvider;
	let tree: DBLockTreeView;
	let driver: CommandDriver;

	suiteSetup(async () => {
		url = await stub.start();
	});

	suiteTeardown(async () => {
		await stub.stop();
		await setDBLockSettings(undefined, undefined);
	});

	setup(async () => {
		clearTestWorkspace();
		resetCompileTaskStore();
		writeProjectFiles(testWorkspaceRoot(), dbFlowSqlnetSingle());
		await setDBLockSettings(url, 'mandant-token');
		stub.requests.length = 0;
		stub.answer = () => ({ body: { items: [] } });
		context = fakeContext();
		// like activate: the tree registers its two commands for real, the driver records the rest
		decoProvider = new ViewFileDecorationProvider(context);
		context.subscriptions.push(decoProvider);
		tree = new DBLockTreeView(decoProvider);
		driver = new CommandDriver(context);
	});

	teardown(async () => {
		driver.dispose();
		for (const sub of context.subscriptions.splice(0)) {
			sub.dispose();
		}
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	const lockedBy = (user: string, file: string = packageSpecPath) => ({ lfs_name: file, lfs_user: user });

	test('Lock current File posts the file of the active editor and refreshes the locks', async () => {
		stub.answer = r => r.method === 'POST' ? { body: { message: 'File locked' } } : { body: { items: [lockedBy(osUser)] } };
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		const handler = await driver.register(async ctx => registerLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		await handler();

		const posts = stub.of('POST');
		assert.strictEqual(posts.length, 1);
		assert.strictEqual(posts[0].url, filePath);
		assert.strictEqual(posts[0].headers.mandant, 'mandant-token');
		assert.strictEqual(posts[0].headers['user-agent'], 'VSCode (dbFlux)');
		assert.ok(posts[0].headers.username, 'the lock is sent with a user name');
		assert.deepStrictEqual(driver.run.infos, ['File locked']);
		assert.deepStrictEqual(driver.run.errors, []);
		// the decorations and the tree both fetch the locks of the project
		await waitUntil(() => stub.of('GET').length >= 2, () => `requests: ${JSON.stringify(stub.requests.map(r => r.url))}`);
		assert.ok(stub.of('GET').every(r => r.url === filesPath && r.headers.mandant === 'mandant-token'));
		assert.deepStrictEqual(driver.run.tasks, [], 'locking builds no task');
	});

	test('Unlock current File deletes the lock of the file of the active editor', async () => {
		stub.answer = r => r.method === 'DELETE' ? { body: { message: 'File unlocked' } } : { body: { items: [] } };
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		const handler = await driver.register(async ctx => registerUnLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		await handler();

		const deletes = stub.of('DELETE');
		assert.strictEqual(deletes.length, 1);
		assert.strictEqual(deletes[0].url, filePath);
		assert.strictEqual(deletes[0].headers.mandant, 'mandant-token');
		assert.deepStrictEqual(driver.run.infos, ['File unlocked']);
		assert.deepStrictEqual(driver.run.errors, []);
	});

	test('#15 Lock current File refuses a file that is not below db/ or static/ of the project', async () => {
		const files = ['.vscode/settings.json', 'build.env', 'other/db/demo/file.sql', 'dbx/file.sql'];
		writeProjectFiles(testWorkspaceRoot(), Object.fromEntries(files.slice(2).map(f => [f, '-- x\n'])));
		writeProjectFiles(testWorkspaceRoot(), { '.vscode/settings.json': '{}\n' });
		const handler = await driver.register(async ctx => registerLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		for (const file of files) {
			await openInEditor(testWorkspaceRoot(), file);
			await handler();
		}
		assert.deepStrictEqual(stub.of('POST'), []);
		assert.deepStrictEqual(driver.run.warnings, files.map(() => 'dbFlux: Only files in db/ and static/ can be locked'));
	});

	test('#15 Lock current File takes a file below static/', async () => {
		stub.answer = r => r.method === 'POST' ? { body: { message: 'File locked' } } : { body: { items: [] } };
		writeProjectFiles(testWorkspaceRoot(), { 'static/f100/src/js/app.js': '// x\n' });
		await openInEditor(testWorkspaceRoot(), 'static/f100/src/js/app.js');
		const handler = await driver.register(async ctx => registerLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		await handler();
		assert.strictEqual(stub.of('POST').length, 1);
		assert.deepStrictEqual(driver.run.warnings, []);
	});

	test('#15 Unlock current File removes the lock of a file outside db/ and static/', async () => {
		stub.answer = r => r.method === 'DELETE' ? { body: { message: 'File unlocked' } } : { body: { items: [] } };
		writeProjectFiles(testWorkspaceRoot(), { '.vscode/settings.json': '{}\n' });
		await openInEditor(testWorkspaceRoot(), '.vscode/settings.json');
		const handler = await driver.register(async ctx => registerUnLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		await handler();
		assert.strictEqual(stub.of('DELETE').length, 1);

		// the button in the view is never disabled, and Unlock is offered whatever the current file is
		const manifest = extensionManifest();
		assert.strictEqual(manifest.contributes.viewsWelcome.find((w: { view: string }) => w.view === 'dbflux.dblock.treeview').enablement, undefined);
		assert.strictEqual(manifest.contributes.commands.find((c: { command: string }) => c.command === 'dbFlux.unlockCurrentFile').enablement, 'inDbFlowProject && dbLockEnabled');
	});

	test('Lock / Unlock current File without an editor do nothing', async () => {
		const lock = await driver.register(async ctx => registerLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		const unlock = await driver.register(async ctx => registerUnLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		await lock();
		await unlock();
		assert.deepStrictEqual(stub.requests, []);
		assert.deepStrictEqual(driver.run.errors, []);
	});

	test('Lock current File: a refused lock only logs the status (current behaviour: no message)', async () => {
		stub.answer = () => ({ status: 409, body: { message: 'locked by someone else' } });
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		const handler = await driver.register(async ctx => registerLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		await handler();

		assert.strictEqual(stub.of('POST').length, 1);
		assert.deepStrictEqual(driver.run.infos, []);
		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(stub.of('GET'), [], 'no refresh after a refused lock');
	});

	test('Lock / Unlock / Refresh without a dbLock URL show an error and send nothing', async () => {
		await setDBLockSettings(undefined, 'mandant-token');
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		const lock = await driver.register(async ctx => registerLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		const unlock = await driver.register(async ctx => registerUnLockCurrentFileCommand(await getProjectInfos(ctx), decoProvider));
		const refresh = await driver.register(() => registerRefreshLockedFiles());
		await lock();
		await unlock();
		await refresh();
		await waitUntil(() => driver.run.errors.length >= 3, () => `errors: ${JSON.stringify(driver.run.errors)}`);
		assert.deepStrictEqual(driver.run.errors, Array(3).fill('dbFlux: No REST-URL provided. Please adjust your settings!'));
		assert.deepStrictEqual(stub.requests, []);
	});

	test('Refresh locked state fetches the locks and decorates locked files by user', async () => {
		const otherFile = 'db/demo/sources/packages/other_pkg.pks';
		stub.answer = () => ({ body: { items: [lockedBy(osUser), lockedBy('someone_else', otherFile)] } });
		const handler = await driver.register(() => registerRefreshLockedFiles());
		await handler();

		await waitUntil(() => decoProvider.getCachedFiles().length === 2, () => `requests: ${JSON.stringify(stub.requests.map(r => r.url))}`);
		assert.deepStrictEqual(stub.of('GET').map(r => r.url), [filesPath]);
		assert.deepStrictEqual(decoProvider.getCachedUsers(), [osUser, 'someone_else']);

		const root = testWorkspaceRoot();
		const mine = await decoProvider.provideFileDecoration(vscode.Uri.file(path.join(root, packageSpecPath)));
		const theirs = await decoProvider.provideFileDecoration(vscode.Uri.file(path.join(root, otherFile)));
		const unlocked = await decoProvider.provideFileDecoration(vscode.Uri.file(path.join(root, 'build.env')));
		assert.strictEqual(mine?.tooltip, 'dbFLow:locked by you');
		assert.strictEqual(theirs?.tooltip, 'dbFLow:locked by someone_else');
		assert.strictEqual(unlocked, undefined);
	});

	test('Refresh locked state updates the dbLock view too', async () => {
		stub.answer = () => ({ body: { items: [lockedBy('anna')] } });
		const handler = await driver.register(() => registerRefreshLockedFiles());
		await handler();

		await waitUntil(() => decoProvider.getCachedFiles().length === 1, () => 'no locks fetched');
		assert.deepStrictEqual((await tree.getChildren(undefined))!.map(u => u.label), ['anna']);
		assert.strictEqual(stub.of('GET').length, 1, 'the locks are fetched once');
	});

	test('Refresh locked state: an unreachable service shows a dbLock error', async () => {
		await setDBLockSettings('http://127.0.0.1:1/', 'mandant-token');
		const handler = await driver.register(() => registerRefreshLockedFiles());
		await handler();
		await waitUntil(() => driver.run.errors.length === 1, () => 'no error shown');
		assert.match(driver.run.errors[0], /^dbFlux \(dbLock\): /);
	});

	test('tree refresh groups the locked files by user', async () => {
		stub.answer = () => ({ body: { items: [lockedBy('anna', 'db/demo/a.sql'), lockedBy('ben', 'db/demo/b.sql'), lockedBy('anna', 'db/demo/c.sql')] } });
		await vscode.commands.executeCommand('dbflux.dblock.treeview.view_refresh');

		const users = (await tree.getChildren(undefined))!;
		assert.deepStrictEqual(users.map(u => u.label), ['anna', 'ben']);
		assert.deepStrictEqual(users.map(u => u.children.map(c => c.file)), [['db/demo/a.sql', 'db/demo/c.sql'], ['db/demo/b.sql']]);
		// a file item runs the click command with itself
		const item = await tree.getTreeItem(users[0].children[0]);
		assert.strictEqual(item.command?.command, 'dbflux.dblock.treeview.item_clicked');
		assert.deepStrictEqual(item.command?.arguments, [users[0].children[0]]);
	});

	test('tree item click opens the locked file, a user item opens nothing', async () => {
		stub.answer = () => ({ body: { items: [lockedBy('anna')] } });
		await vscode.commands.executeCommand('dbflux.dblock.treeview.view_refresh');
		const [user] = (await tree.getChildren(undefined))!;

		await vscode.commands.executeCommand('dbflux.dblock.treeview.item_clicked', user);
		await new Promise(resolve => setTimeout(resolve, 200));
		assert.strictEqual(vscode.window.activeTextEditor, undefined);

		await vscode.commands.executeCommand('dbflux.dblock.treeview.item_clicked', user.children[0]);
		await waitUntil(() => vscode.window.activeTextEditor !== undefined, () => 'no editor opened');
		assert.strictEqual(vscode.window.activeTextEditor!.document.uri.fsPath, path.join(testWorkspaceRoot(), packageSpecPath));
	});

	suite('Compile current File with dbLock enabled', () => {
		let originalIsDBLockEnabled: () => boolean;

		suiteSetup(() => {
			originalIsDBLockEnabled = ConfigurationManager.isDBLockEnabled;
			(ConfigurationManager as any).isDBLockEnabled = () => true;
		});

		suiteTeardown(() => {
			(ConfigurationManager as any).isDBLockEnabled = originalIsDBLockEnabled;
		});

		async function compile(): Promise<void> {
			await openInEditor(testWorkspaceRoot(), packageSpecPath);
			const handler = await driver.register(async ctx => registerCompileFileCommand(await getProjectInfos(ctx), ctx, 'dbFlux.compileFile'));
			await handler();
		}

		test('a file locked by another user is refused without building a task', async () => {
			stub.answer = () => ({ body: { items: [lockedBy('someone_else')] } });
			await compile();
			await waitUntil(() => driver.run.warnings.length === 1, () => `warnings: ${JSON.stringify(driver.run.warnings)}`);
			assert.deepStrictEqual(driver.run.warnings, ['File is locked by User someone_else. You have to unlock the file first!']);
			assert.deepStrictEqual(stub.of('GET').map(r => r.url), [filePath]);
			await new Promise(resolve => setTimeout(resolve, 200));
			assert.deepStrictEqual(driver.run.tasks, []);
		});

		test('a file locked by the current user compiles', async () => {
			stub.answer = () => ({ body: { items: [lockedBy(osUser)] } });
			await compile();
			const tasks = await driver.waitForTasks();
			assert.strictEqual(tasks.length, 1);
			assert.deepStrictEqual(driver.run.warnings, []);
		});

		test('an unlocked file compiles', async () => {
			await compile();
			const tasks = await driver.waitForTasks();
			assert.strictEqual(tasks.length, 1);
			assert.deepStrictEqual(stub.of('GET').map(r => r.url), [filePath]);
		});
	});
});
