import * as assert from 'assert';
import * as vscode from 'vscode';

import { LoggingService } from '../../../helper/LoggingService';
import { getProjectInfos, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { CompileTaskProvider } from '../../../provider/CompileTaskProvider';
import { CompileTaskStore, setAppPassword } from '../../../stores/CompileTaskStore';
import { compileFileRequest } from '../../../stores/TaskRunRequest';
import { stubMessages, IMessages } from '../../helpers/commandDriver';
import { captureEnvironment } from '../../helpers/environmentSnapshot';
import { withEnvironment } from '../../helpers/environment';
import { dbFlowRest, dbFlowSqlnetSingle, dbFluxRestSecrets, dbFluxRestState, levelAValues, packageSpecPath, packageSpecSource } from '../../helpers/fixtureProjects';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A of the REST settings of a project (#30): which mode, client token, http permission and proxy a
// project has, where the values come from, and what the REST scripts get. Both project modes.

suite('Level A: REST settings of a project (#30)', function () {
	this.timeout(10000);

	let messages: IMessages;
	let environment: ReturnType<typeof withEnvironment>;

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		messages = stubMessages();
		// the machine running the tests may have REST settings of its own
		environment = withEnvironment({ REST_CLIENT_TOKEN: undefined, REST_OAUTH_BASIC_B64: undefined, REST_ALLOW_HTTP: undefined });
	});

	teardown(async () => {
		environment.dispose();
		messages.dispose();
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	// the REST project of the fixtures with further apply.env lines; the last assignment wins, like in bash
	function dbFlowContext(...applyLines: string[]): vscode.ExtensionContext {
		const files = dbFlowRest();
		writeProjectFiles(testWorkspaceRoot(), { ...files, 'apply.env': files['apply.env'] + applyLines.join('\n') + '\n' });
		return fakeContext();
	}

	function dbFluxContext(state: Record<string, unknown> = {}, secrets = dbFluxRestSecrets(testWorkspaceRoot())): vscode.ExtensionContext {
		writeProjectFiles(testWorkspaceRoot(), { [packageSpecPath]: packageSpecSource });
		return fakeContext({ ...dbFluxRestState, ...state }, secrets);
	}

	const settings = (p: IProjectInfos) => ({ restUsesOauth: p.restUsesOauth, restClientToken: p.restClientToken, restAllowHttp: p.restAllowHttp, restProxy: p.restProxy, dbAppPwd: p.dbAppPwd, isValid: p.isValid });

	async function restEnv(context: vscode.ExtensionContext) {
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		compileFileRequest.submit({ onlyTrigger: false });
		const [task] = await new CompileTaskProvider(context).provideTasks() ?? [];
		return captureEnvironment(task).env;
	}
	const newKeys = (env: Record<string, string | undefined>) => ['DBPASS', 'REST_USES_OAUTH', 'REST_CLIENT_TOKEN', 'REST_ALLOW_HTTP', 'REST_PROXY'].map(k => env[`DBFLOW_${k}`]);

	const proxy = 'http://proxy.example:3128';

	test('dbFlow: a project without the new settings stays an OAuth project', async () => {
		const files = dbFlowRest();
		writeProjectFiles(testWorkspaceRoot(), { ...files, 'apply.env': files['apply.env'].replace(/^REST_CLIENT_TOKEN=.*\n/m, '') });

		assert.deepStrictEqual(settings(await getProjectInfos(fakeContext())),
			{ restUsesOauth: true, restClientToken: undefined, restAllowHttp: false, restProxy: undefined, dbAppPwd: levelAValues.restBasicB64, isValid: true });
		assert.deepStrictEqual(messages.errors, []);
	});

	test('dbFlux: a project without the new settings stays an OAuth project', async () => {
		const root = testWorkspaceRoot();
		const context = dbFluxContext({}, { [`${root}|dbFlux_REST_OAUTH_BASIC_B64`]: levelAValues.restBasicB64 });

		assert.deepStrictEqual(settings(await getProjectInfos(context)),
			{ restUsesOauth: true, restClientToken: undefined, restAllowHttp: false, restProxy: undefined, dbAppPwd: levelAValues.restBasicB64, isValid: true });
	});

	test('dbFlow: the settings come from apply.env and reach the script', async () => {
		const context = dbFlowContext('REST_ALLOW_HTTP=true', `REST_PROXY=${proxy}`);

		assert.deepStrictEqual(settings(await getProjectInfos(context)),
			{ restUsesOauth: true, restClientToken: levelAValues.restClientToken, restAllowHttp: true, restProxy: proxy, dbAppPwd: levelAValues.restBasicB64, isValid: true });
		assert.deepStrictEqual(newKeys(await restEnv(context)), [levelAValues.restBasicB64, 'TRUE', levelAValues.restClientToken, 'TRUE', proxy]);
	});

	test('dbFlux: the settings come from workspaceState, the client token from the secrets', async () => {
		const context = dbFluxContext({ dbFlux_REST_ALLOW_HTTP: 'TRUE', dbFlux_REST_PROXY: proxy });

		assert.deepStrictEqual(newKeys(await restEnv(context)), [levelAValues.restBasicB64, 'TRUE', levelAValues.restClientToken, 'TRUE', proxy]);
	});

	for (const value of ['FALSE', 'false']) {
		test(`dbFlow: REST_USES_OAUTH=${value} needs no token URL and no Basic B64`, async () => {
			const context = dbFlowContext(`REST_USES_OAUTH=${value}`, 'REST_OAUTH_TOKEN_URL=', 'REST_OAUTH_BASIC_B64=');
			const infos = await getProjectInfos(context);

			assert.deepStrictEqual([infos.restUsesOauth, infos.isValid], [false, true]);
			assert.deepStrictEqual(messages.errors, []);
			assert.deepStrictEqual(newKeys(await restEnv(context)), ['', 'FALSE', levelAValues.restClientToken, 'FALSE', '']);
		});
	}

	for (const value of ['', 'TRUE', 'yes']) {
		test(`dbFlow: REST_USES_OAUTH=${value} keeps OAuth on, only FALSE turns it off`, async () => {
			assert.strictEqual((await getProjectInfos(dbFlowContext(`REST_USES_OAUTH=${value}`))).restUsesOauth, true);
		});
	}

	test('dbFlux: token-only mode needs no token URL, and a stored Basic B64 is not handed over', async () => {
		const context = dbFluxContext({ dbFlux_REST_USES_OAUTH: 'FALSE', dbFlux_REST_OAUTH_TOKEN_URL: undefined });

		assert.strictEqual((await getProjectInfos(context)).isValid, true);
		assert.deepStrictEqual(newKeys(await restEnv(context)), ['', 'FALSE', levelAValues.restClientToken, 'FALSE', '']);
	});

	test('OAuth mode still needs the token URL', async () => {
		const infos = await getProjectInfos(dbFlowContext('REST_OAUTH_TOKEN_URL='));

		assert.strictEqual(infos.isValid, false);
		assert.match(messages.errors[0], /Connection configuration incomplete/);
	});

	for (const [mode, context] of [['dbFlow', () => dbFlowContext('REST_ALLOW_HTTP=FALSE')], ['dbFlux', () => dbFluxContext()]] as const) {
		test(`${mode}: the environment wins over the stored client token, Basic B64 and http permission`, async () => {
			Object.assign(process.env, { REST_CLIENT_TOKEN: 'env-token', REST_OAUTH_BASIC_B64: 'ZW52', REST_ALLOW_HTTP: 'True' });

			assert.deepStrictEqual(newKeys(await restEnv(context())), ['ZW52', 'TRUE', 'env-token', 'TRUE', '']);
		});
	}

	test('token-only mode asks for no API key and keeps the session password untouched', async () => {
		let prompts = 0;
		const original = vscode.window.showInputBox;
		(vscode.window as any).showInputBox = async () => { prompts++; return undefined; };
		try {
			const infos = await getProjectInfos(dbFlowContext('REST_USES_OAUTH=FALSE'));
			assert.strictEqual(await setAppPassword(infos), true);
			assert.strictEqual(prompts, 0);
			assert.strictEqual(CompileTaskStore.getInstance().appPwd, undefined);

			// OAuth without a stored credential still asks
			assert.strictEqual(await setAppPassword(await getProjectInfos(dbFlowContext('REST_OAUTH_BASIC_B64='))), false);
			assert.strictEqual(prompts, 1);
		} finally {
			(vscode.window as any).showInputBox = original;
		}
	});

	test('a SQLNET script gets none of the REST settings, even when the token is in the environment', async () => {
		process.env.REST_CLIENT_TOKEN = 'env-token';
		writeProjectFiles(testWorkspaceRoot(), dbFlowSqlnetSingle());
		const env = await restEnv(fakeContext());

		assert.ok(!Object.values(env).includes('env-token'), JSON.stringify(env));
	});

	test('no secret is logged while the project is loaded and the task is built, also for an incomplete configuration', async () => {
		const logged: string[] = [];
		const channel = (LoggingService as any).outputChannel;
		const level = (LoggingService as any).logLevel;
		(LoggingService as any).outputChannel = { appendLine: (line: string) => { logged.push(line); } };
		(LoggingService as any).logLevel = 'DEBUG';
		try {
			const secretProxy = 'REST_PROXY=http://user:proxy-secret@proxy.example:3128';
			await restEnv(dbFlowContext(secretProxy));
			await getProjectInfos(dbFlowContext(secretProxy, 'REST_OAUTH_TOKEN_URL='));
		} finally {
			(LoggingService as any).outputChannel = channel;
			(LoggingService as any).logLevel = level;
		}
		const output = [...logged, ...messages.errors].join('\n');
		assert.match(output, /Connection configuration incomplete/);
		for (const secret of [levelAValues.restClientToken, levelAValues.restBasicB64, 'proxy-secret']) {
			assert.ok(!output.includes(secret), `${secret} is logged`);
		}
	});
});
