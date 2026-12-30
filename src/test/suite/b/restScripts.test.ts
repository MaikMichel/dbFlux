import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import {
	apexExportFiles, apexInstallPath, pluginImagePath, pluginImageSource, reportSqlSource, restModulePath, restModuleSource, restReportSqlPath,
	staticJsPath, staticJsSource,
} from '../../helpers/compileCells';
import { IScriptResult, loadEnvironmentSnapshot, runSnapshotScript } from '../../helpers/environmentSnapshot';
import { IFakeResponse, IFakeRestCompile, IFakeRestCompileOptions, readZipEntries, startFakeRestCompile } from '../../helpers/fakeRestCompile';
import { exportProjects, pluginFileName, pluginName, staticFileSource } from '../../helpers/exportProjects';
import { packageSpecPath, packageSpecSource, tokenOnlyEnv } from '../../helpers/fixtureProjects';
import { shellDir, snapshotDir } from '../../helpers/paths';
import { createScriptProject } from '../../helpers/testProject';
import { storedZip } from '../../helpers/zip';

// Level B: every REST cell runs with its environment snapshot of level A (a/restCells.snapshot.test.ts)
// against the fake rest_compile, in OAuth and in token-only mode.
// The rules come from the "Client contract" section of dbFlow's scripts/setup/rest_compile/readme.md.

// characters a curl config file would interpret, if the scripts didn't escape them
const clientToken = 'client "token" \\n $HOME';
const basicB64 = Buffer.from('fake-client:fake-secret').toString('base64');

// the project level A built the snapshots in
const { appId, staticFile, pluginFile, pluginFolder, packageSpec, restModule, apexFolder } = exportProjects.SINGLE;
const staticFolder = path.posix.dirname(path.posix.dirname(staticFile));
const pluginSource = `${pluginFolder}/src`;

interface IRestCell {
	name: string;                          // the command: its snapshot is <name>.REST
	variant?: string;                      // snapshot <name>.REST.<variant>
	script: string;
	endpoint: string;
	files?: Record<string, string>;
	params: Record<string, string>;        // exactly the parameter headers the endpoint must get
	zip?: Record<string, string>;          // export: the content of the answer ...
	exported?: Record<string, string>;     // ... and the files the project holds afterwards
}

const uploadSql = 'set serveroutput on\nbegin\n  null;\nend;\n/\n';

// "old" shows that a failed export changes nothing.
const restCells: IRestCell[] = [
	{
		name: 'compileFile', script: 'rest_compile.sh', endpoint: 'compile',
		files: { [packageSpecPath]: packageSpecSource },
		params: { 'file-name': packageSpecPath },
	},
	{
		name: 'compileFile', variant: 'install', script: 'rest_compile.sh', endpoint: 'impapp',
		files: apexExportFiles(apexInstallPath, appId),
		params: { 'target-app-id': appId },
	},
	{
		name: 'compileFile', variant: 'rest-module', script: 'rest_compile.sh', endpoint: 'compile',
		files: { [restModulePath]: restModuleSource },
		params: { 'file-name': restModulePath },
	},
	{
		name: 'compileFile', variant: 'report', script: 'rest_compile.sh', endpoint: 'compile',
		files: { [restReportSqlPath]: reportSqlSource },
		params: { 'file-name': restReportSqlPath },
	},
	// the source, and next to it the upload SQL file the command wrote
	{
		name: 'compileFile', variant: 'static-js', script: 'rest_compile.sh', endpoint: 'compile',
		files: { [staticJsPath]: staticJsSource, [`${staticJsPath}.sql`]: uploadSql },
		params: { 'file-name': `${staticJsPath}.sql` },
	},
	{
		name: 'compileFile', variant: 'plugin-file', script: 'rest_compile.sh', endpoint: 'compile',
		files: { [pluginImagePath]: pluginImageSource, [`${pluginImagePath}.sql`]: uploadSql },
		params: { 'file-name': `${pluginImagePath}.sql` },
	},
	{
		name: 'compileSchemas', script: 'rest_compile_schema.sh', endpoint: 'compileschema',
		params: { 'compile-all': 'FALSE', 'db-folder': 'db', 'warning-string': 'NIX', 'warning-excludes': '-1' },
	},
	{
		name: 'exportAPEX', script: 'rest_export_app.sh', endpoint: 'expapp',
		files: { [`${apexFolder}/install.sql`]: 'old' },
		params: { 'app-id': appId },
		zip: { [`f${appId}/install.sql`]: 'new' }, exported: { [`${apexFolder}/install.sql`]: 'new' },
	},
	{
		name: 'exportAPEXPlugin', script: 'rest_export_plug.sh', endpoint: 'expplugin',
		files: { [`${pluginFolder}/${pluginFileName}.sql`]: 'old' },
		params: { 'app-id': appId, 'plugin-name': pluginName },
		zip: { [`f${appId}.sql`]: 'new' }, exported: { [`${pluginFolder}/${pluginFileName}.sql`]: 'new' },
	},
	{
		name: 'exportPluginFiles', script: 'rest_export_plugin_files.sh', endpoint: 'exppluginfiles',
		files: { [pluginFile]: 'old' },
		params: { 'app-id': appId, 'plugin-name': pluginName },
		zip: { [`js/${pluginFileName}.js`]: 'new', 'css/more.css': 'more' }, exported: { [pluginFile]: 'new', [`${pluginSource}/css/more.css`]: 'more' },
	},
	{
		name: 'exportCurrentPluginFile', script: 'rest_export_plugin_files.sh', endpoint: 'exppluginfiles',
		files: { [pluginFile]: 'old' },
		params: { 'app-id': appId, 'plugin-name': pluginName, 'file-name': `js/${pluginFileName}.js` },
		zip: { [`js/${pluginFileName}.js`]: 'new' }, exported: { [pluginFile]: 'new' },
	},
	{
		name: 'exportStaticFiles', script: 'rest_export_static_files.sh', endpoint: 'expstatics',
		files: { [staticFile]: 'old' },
		params: { 'app-id': appId },
		zip: { 'js/demo.js': 'new', 'css/more.css': 'more' }, exported: { [staticFile]: 'new', [`${staticFolder}/css/more.css`]: 'more' },
	},
	{
		name: 'exportCurrentStaticFile', script: 'rest_export_static_files.sh', endpoint: 'expstatics',
		files: { [staticFile]: 'old' },
		params: { 'app-id': appId, 'file-name': 'js/demo.js' },
		zip: { 'js/demo.js': 'new' }, exported: { [staticFile]: 'new' },
	},
	{
		// exports into a new folder, the schema folder stays as it is
		name: 'exportSchema', script: 'rest_export_schema.sh', endpoint: 'expschema',
		files: { [packageSpec]: 'old' },
		params: { 'grants-with-object': 'false' },
		zip: { 'sources/packages/demo_pkg.pks': 'new' }, exported: { [packageSpec]: 'old', 'db/demo_new/sources/packages/demo_pkg.pks': 'new' },
	},
	{
		name: 'exportObject', script: 'rest_export_schema.sh', endpoint: 'expschema',
		files: { [packageSpec]: 'old' },
		params: { 'grants-with-object': 'false', folder: 'sources/packages', 'file-name': 'demo_pkg.pks' },
		zip: { 'sources/packages/demo_pkg.pks': 'new' }, exported: { [packageSpec]: 'new' },
	},
	{
		name: 'exportREST', script: 'rest_export_rest.sh', endpoint: 'exprest',
		files: { [`${restModule}/demo.module.sql`]: 'old' },
		params: { 'module-name': 'demo' },
		zip: { 'demo.module.sql': 'new' }, exported: { [`${restModule}/demo.module.sql`]: 'new' },
	},
	{
		name: 'removeCurrentStaticFile', script: 'rest_remove_static_file.sh', endpoint: 'rmstaticfile',
		files: { [staticFile]: staticFileSource },
		params: { 'app-id': appId, 'file-name': 'js/demo.js', 'file-ext': 'js' },
	},
];
const cellNamed = (name: string, variant?: string) => restCells.find(cell => cell.name === name && cell.variant === variant)!;
const snapshotOf = (cell: IRestCell) => `${cell.name}.REST${cell.variant ? `.${cell.variant}` : ''}`;
const compileFile = cellNamed('compileFile');
const compileSchema = cellNamed('compileSchemas');
const exportApp = cellNamed('exportAPEX');

// every parameter header of the rest_compile endpoints (readme: "Request headers")
const parameterHeaders = ['app-id', 'file-name', 'export-options', 'plugin-name', 'file-ext', 'folder', 'grants-with-object', 'module-name',
	'compile-all', 'db-folder', 'enable-warnings', 'warning-string', 'warning-excludes', 'target-app-id', 'target-schema', 'target-workspace'];

const authModes = [{ auth: 'OAuth', oauth: true }, { auth: 'token-only', oauth: false }];

// Forwards absolute-form requests to the fake and records their URLs: the host of the REST URLs
// doesn't resolve, so a request that skips the proxy fails.
async function startProxy(target: string) {
	const urls: string[] = [];
	const server = http.createServer((req, res) => {
		urls.push(`${req.method} ${req.url}`);
		const forwarded = http.request(target + new URL(req.url!).pathname, { method: req.method, headers: req.headers }, answer => {
			res.writeHead(answer.statusCode!, answer.headers);
			answer.pipe(res);
		});
		req.pipe(forwarded);
	});
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
	return {
		url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		urls,
		close: () => new Promise<void>(resolve => server.close(() => resolve())),
	};
}

suite('Level B: REST scripts follow the Client contract', () => {
	let project: string;
	let server: IFakeRestCompile;   // of the last run
	let curlDir: string;            // a curl that logs its arguments and runs the real one
	const realCurl = execFileSync('sh', ['-c', 'command -v curl']).toString().trim();

	setup(() => {
		curlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-b-curl-'));
		fs.writeFileSync(path.join(curlDir, 'curl'),
			`#!/usr/bin/env bash\nprintf '%s\\n' "--call--" "$@" >> '${curlDir}/argv'\nexec '${realCurl}' "$@"\n`, { mode: 0o755 });
	});

	// also before a second run in one test
	async function disposeRun() {
		await server?.close();
		if (project) {
			fs.rmSync(project, { recursive: true, force: true });
		}
	}

	teardown(async () => {
		await disposeRun();
		fs.rmSync(curlDir, { recursive: true, force: true });
	});

	const curlArgv = () => fs.existsSync(path.join(curlDir, 'argv')) ? fs.readFileSync(path.join(curlDir, 'argv'), 'utf8') : '';

	async function run(cell: IRestCell, oauth: boolean, env: Record<string, string> = {}, options: IFakeRestCompileOptions = {}): Promise<IScriptResult> {
		await disposeRun();
		const route = `POST ${cell.endpoint}`;
		server = await startFakeRestCompile({
			oauth, basicB64, clientToken, dropUnderscoreHeaders: true, ...options,
			responses: { ...(cell.zip ? { [route]: { contentType: 'application/zip', body: storedZip(cell.zip) } } : {}), ...options.responses },
		});
		project = createScriptProject(cell.files ?? {});
		return runSnapshotScript(loadEnvironmentSnapshot(snapshotOf(cell)), {
			WORKSPACE: project, APP_ID: appId, REST_URL: server.sqlUrl, REST_TOKEN_URL: server.tokenUrl, REST_BASIC_B64: basicB64, REST_CLIENT_TOKEN: clientToken,
		}, {
			cwd: project,
			env: {
				PATH: `${curlDir}:${process.env.PATH}`,
				DBFLOW_REST_ALLOW_HTTP: 'TRUE',   // the fake speaks http
				...(oauth ? {} : tokenOnlyEnv),
				...env,
			},
		});
	}

	const answering = (cell: IRestCell, answer: IFakeResponse): IFakeRestCompileOptions => ({ responses: { [`POST ${cell.endpoint}`]: answer } });
	const output = (result: IScriptResult) => `exit ${result.code}\n${result.stdout}\n${result.stderr}`;

	const assertProjectFiles = (files: Record<string, string>) => {
		for (const [file, content] of Object.entries(files)) {
			assert.strictEqual(fs.readFileSync(path.join(project, file), 'utf8'), content, file);
		}
	};

	test('every REST snapshot and every rest_*.sh script has a case here', () => {
		assert.deepStrictEqual(restCells.map(cell => `${snapshotOf(cell)}.json`).sort(),
			fs.readdirSync(snapshotDir).filter(file => file.split('.')[1] === 'REST').sort());
		assert.deepStrictEqual([...new Set(restCells.map(cell => cell.script))].sort(),
			fs.readdirSync(shellDir).filter(file => /^rest_.*\.sh$/.test(file)).sort());
		for (const cell of restCells) {
			assert.strictEqual(loadEnvironmentSnapshot(snapshotOf(cell)).script, cell.script, cell.name);
		}
	});

	for (const cell of restCells) {
		for (const { auth, oauth } of authModes) {
			suite(`${snapshotOf(cell)} (${cell.script}) / ${auth}`, () => {
				test('sends the credentials of the mode and every parameter under its hyphen name', async () => {
					const result = await run(cell, oauth);

					assert.strictEqual(result.code, 0, output(result));
					assert.deepStrictEqual(server.requests.map(r => r.route), [...(oauth ? ['POST token'] : []), `POST ${cell.endpoint}`]);
					for (const request of server.requests) {
						assert.deepStrictEqual(Object.keys(request.headers).filter(name => name.includes('_')), []);
					}
					const headers = server.requestsTo(`POST ${cell.endpoint}`)[0].headers;
					assert.strictEqual(headers['x-dbflow-token'], clientToken);
					assert.strictEqual(headers.authorization, oauth ? `Bearer ${server.accessToken}` : undefined);
					const params = Object.fromEntries(parameterHeaders.filter(name => headers[name]).map(name => [name, headers[name]]));
					assert.deepStrictEqual(params, Object.fromEntries(parameterHeaders.filter(name => name in cell.params).map(name => [name, cell.params[name]])));
					assertProjectFiles(cell.exported ?? {});
				});

				test('keeps the secrets out of the arguments of curl', async () => {
					await run(cell, oauth);

					const argv = curlArgv();
					assert.strictEqual(argv.split('--call--').length - 1, server.requests.length, argv);
					assert.ok(server.requests.length > 0);
					for (const secret of [clientToken, 'client "token"', basicB64, server.accessToken]) {
						assert.ok(!argv.includes(secret), argv);
					}
					assert.doesNotMatch(argv, /authorization|x-dbflow-token/i);
				});

				test('sends the browser headers and accept-encoding on every request', async () => {
					await run(cell, oauth);

					assert.ok(server.requests.length > 0);
					for (const { headers } of server.requests) {
						assert.match(headers['user-agent'] ?? '', /^Mozilla\/5\.0 \(Macintosh; Intel Mac OS X 10_15_7\) .*Chrome\/\S+ Safari\/\S+$/);
						assert.strictEqual(headers['accept-language'], 'en-US,en;q=0.9');
						assert.match(String(headers['accept-encoding']), /gzip/);
						assert.deepStrictEqual(
							['dest', 'mode', 'site', 'user'].map(name => headers[`sec-fetch-${name}`]),
							['document', 'navigate', 'none', '?1']);
					}
				});

				test('sends every request through REST_PROXY', async () => {
					// the fake's port is only known once it runs, so the proxy gets its own fake
					const target = await startFakeRestCompile({
						oauth, basicB64, clientToken,
						responses: cell.zip ? { [`POST ${cell.endpoint}`]: { contentType: 'application/zip', body: storedZip(cell.zip) } } : {},
					});
					const proxy = await startProxy(target.baseUrl);
					try {
						const base = 'http://rest.invalid/ords/demo';
						const result = await run(cell, oauth, {
							DBFLOW_REST_PROXY: proxy.url,
							DBFLOW_REST_SQL_URL: `${base}/dbflow/deploy`,
							DBFLOW_REST_OAUTH_TOKEN_URL: oauth ? `${base}/oauth/token` : '',
						});
						assert.strictEqual(result.code, 0, output(result));
						assert.deepStrictEqual(proxy.urls, [...(oauth ? [`POST ${base}/oauth/token`] : []), `POST ${base}/dbflow/deploy/${cell.endpoint}`]);
					} finally {
						await proxy.close();
						await target.close();
					}
				});

				test('stops before any request without a client token and names the variable', async () => {
					const result = await run(cell, oauth, { DBFLOW_REST_CLIENT_TOKEN: '' });

					assert.notStrictEqual(result.code, 0, output(result));
					assert.match(result.plain, /REST_CLIENT_TOKEN/);
					assert.strictEqual(server.requests.length, 0);
					assertProjectFiles(cell.files ?? {});
				});

				test('stops before any request on http:// unless REST_ALLOW_HTTP is TRUE', async () => {
					for (const allowed of ['FALSE', '']) {
						const result = await run(cell, oauth, { DBFLOW_REST_ALLOW_HTTP: allowed });

						assert.notStrictEqual(result.code, 0, output(result));
						assert.match(result.plain, /REST_SQL_URL.*REST_ALLOW_HTTP/);
						assert.strictEqual(server.requests.length, 0);
					}
				});

				test('fails on a rejection (400 and 401) and shows its message', async () => {
					for (const [status, fixture] of [[400, 'rejected-400.json'], [401, 'rejected-401.json']] as [number, string][]) {
						const message = `rejected for a test with ${status}`;
						const body = { ...JSON.parse(fs.readFileSync(path.join(shellDir, '../../test/fakes/rest_compile', fixture), 'utf8')), message };
						const result = await run(cell, oauth, {}, answering(cell, { status, body }));

						assert.notStrictEqual(result.code, 0, output(result));
						assert.ok(result.plain.includes(message), output(result));
						assert.doesNotMatch(result.plain, /ORA-ERROR|Successful|export done|done exporting|removing done/);
						assertProjectFiles(cell.files ?? {});
					}
				});

				test('fails on success:false with HTTP 200', async () => {
					const result = await run(cell, oauth, {}, answering(cell, { fixture: 'export-error.json' }));

					assert.notStrictEqual(result.code, 0, output(result));
					assert.match(result.plain, /^ERROR .*:1:1 ORA-01403: no data found$/m);
					assert.doesNotMatch(result.plain, /Successful|export done|done exporting|removing done/);
					assertProjectFiles(cell.files ?? {});
				});

				test('fails on an error page of ORDS and shows its text, not its markup', async () => {
					const result = await run(cell, oauth, {}, answering(cell, { status: 404, fixture: 'ords-404.json' }));

					assert.notStrictEqual(result.code, 0, output(result));
					assert.match(result.plain, /^Not Found .*HTTP Status Code: 404 Request ID: fake /m);
					assert.match(result.plain, /HTTP status 404/);
					assert.doesNotMatch(result.plain, /<\/?[a-z]|background-image|mainBox/i);
					assertProjectFiles(cell.files ?? {});
				});

				test('fails on a non-JSON error page and shows the page and its status', async () => {
					const result = await run(cell, oauth, {}, answering(cell, { status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' }));

					assert.notStrictEqual(result.code, 0, output(result));
					assert.match(result.plain, /^Bad Gateway$/m);
					assert.match(result.plain, /HTTP status 502/);
					assertProjectFiles(cell.files ?? {});
				});
			});
		}
	}

	suite('credentials and URLs', () => {
		test('only FALSE turns OAuth off, case ignored', async () => {
			for (const [value, oauth] of [['false', false], ['', true], ['no', true]] as [string, boolean][]) {
				const result = await run(compileFile, oauth, { DBFLOW_REST_USES_OAUTH: value });
				assert.strictEqual(result.code, 0, `"${value}" ${output(result)}`);
				assert.strictEqual(server.requestsTo('POST token').length, oauth ? 1 : 0, value);
			}
		});

		test('refuses http:// in any case, and the token URL only with OAuth', async () => {
			const urls = { DBFLOW_REST_ALLOW_HTTP: 'false', DBFLOW_REST_SQL_URL: 'https://127.0.0.1:1/deploy', DBFLOW_REST_OAUTH_TOKEN_URL: 'HTTP://127.0.0.1:1/token' };
			let result = await run(compileFile, true, urls);
			assert.notStrictEqual(result.code, 0);
			assert.match(result.plain, /REST_OAUTH_TOKEN_URL.*REST_ALLOW_HTTP/);
			assert.doesNotMatch(result.plain, /REST_SQL_URL/);
			assert.strictEqual(curlArgv(), '');

			result = await run(compileFile, false, urls);
			assert.doesNotMatch(result.plain, /REST_ALLOW_HTTP/);
			assert.match(curlArgv(), /https:\/\/127\.0\.0\.1:1\/deploy\/compile/);
		});

		test('refuses a secret that holds a line break', async () => {
			for (const lineBreak of ['\n', '\r']) {
				for (const [name, value] of Object.entries({
					DBFLOW_REST_CLIENT_TOKEN: `${clientToken}${lineBreak}header = "x-injected: 1"`,
					DBFLOW_DBPASS: `${basicB64}${lineBreak}header = "x-injected: 1"`,
				})) {
					const result = await run(compileFile, true, { [name]: value }, { basicB64: undefined });
					assert.notStrictEqual(result.code, 0, output(result));
					assert.match(result.plain + result.stderr, /line break/);
					assert.ok(!output(result).includes('client "token"'), 'the secret must not be printed');
					assert.strictEqual(server.requests.length, 0);
				}
			}
		});

		test('refuses an access token that holds a line break', async () => {
			const result = await run(compileFile, true, {}, { responses: { 'POST token': { body: { access_token: 'abc\nheader = "x-injected: 1"', expires_in: 3600 } } } });
			assert.notStrictEqual(result.code, 0, output(result));
			assert.match(result.plain + result.stderr, /line break/);
			assert.deepStrictEqual(server.requests.map(r => r.route), ['POST token']);
		});

		test('stops when the token request is refused, and shows the answer', async () => {
			for (const cell of restCells) {
				const result = await run(cell, true, {}, { basicB64: 'b3RoZXI6Y2xpZW50' });
				assert.notStrictEqual(result.code, 0, output(result));
				assert.match(result.plain, /invalid_client/);
				assert.deepStrictEqual(server.requests.map(r => r.route), ['POST token']);
				assertProjectFiles(cell.files ?? {});
			}
		});
	});

	suite('Compile current File, the other sub-paths', () => {
		const payload = () => server.requestsTo('POST compile')[0];

		for (const [variant, source, dist, reference] of [
			['static-js', staticJsPath, `static/f${appId}/dist/js/demo.js.sql`, '#APP_FILES#js/demo#MIN#.js'],
			['plugin-file', pluginImagePath, `plugin/f${appId}/DEMO_PLUGIN/dist/demo_plugin.png.sql`, '#PLUGIN_FILES#demo_plugin.png'],
		]) {
			const cell = cellNamed('compileFile', variant);

			test(`${variant}: sends the upload SQL file, moves it to dist and prints the reference`, async () => {
				const result = await run(cell, false);

				assert.strictEqual(result.code, 0, output(result));
				assert.deepStrictEqual(readZipEntries(payload().body), [{ name: `${source}.sql`, content: uploadSql }]);
				assertProjectFiles({ [dist]: uploadSql, [source]: cell.files![source] });
				assert.ok(!fs.existsSync(path.join(project, `${source}.sql`)), 'the upload SQL file is moved');
				assert.ok(result.plain.includes(`Reference file by using: ${reference}`), output(result));
			});

			test(`${variant}: a failed upload leaves the upload SQL file in src`, async () => {
				const result = await run(cell, false, {}, answering(cell, { fixture: 'post-compile-error.json' }));

				assert.notStrictEqual(result.code, 0, output(result));
				assertProjectFiles(cell.files!);
				assert.ok(!fs.existsSync(path.join(project, dist)));
				assert.doesNotMatch(result.plain, /Reference file/);
			});
		}

		const install = cellNamed('compileFile', 'install');

		test('install.sql: imports the files it includes, as they are, into the chosen application', async () => {
			const result = await run(install, false, { DBFLOW_TARGET_APP_ID: '4711' });

			assert.strictEqual(result.code, 0, output(result));
			assert.match(result.plain, /Successful/);
			const [request] = server.requestsTo('POST impapp');
			assert.strictEqual(request.headers['target-app-id'], '4711');
			assert.strictEqual(request.headers['content-type'], 'text/plain');
			const folder = path.posix.dirname(apexInstallPath);
			assert.strictEqual(request.body.toString(), install.files![`${folder}/application/set_environment.sql`] + install.files![`${folder}/application/pages/page_00001.sql`]);
		});

		test('install.sql: stops before any request when an included file is missing, or nothing is included', async () => {
			for (const content of ['@@application/missing.sql\n', 'prompt nothing\n']) {
				const result = await run({ ...install, files: { [apexInstallPath]: content } }, false);

				assert.notStrictEqual(result.code, 0, output(result));
				assert.match(result.plain, content.includes('missing') ? /application\/missing\.sql does not exist/ : /includes no file/);
				assert.strictEqual(server.requests.length, 0);
			}
		});
	});

	suite('compile problems', () => {
		const compiled = (...entries: object[]): IFakeResponse => ({ body: { success: true, file_name: packageSpecPath, log_results: entries } });

		test('shows user_errors that arrive with success:true, without failing the task', async () => {
			const result = await run(compileFile, true, {}, answering(compileFile, compiled({
				statement_type: 'PACKAGE', status: 'WARNING', error_message: 'ORA-24344: success with compilation error',
				user_errors: [
					{ attribute: 'ERROR', typeid: 'PLS-00103', fileinfo: `${packageSpecPath}:3:5`, errtext: 'Encountered the symbol "END"' },
					{ attribute: 'WARNING', typeid: 'PLW-06009', fileinfo: `${packageSpecPath}:7:1`, errtext: 'OTHERS handler does not end in RAISE' },
				],
			})));

			assert.strictEqual(result.code, 0, output(result));
			assert.match(result.plain, /^ERROR PLS-00103 db\/demo\/sources\/packages\/demo_pkg\.pks:3:5 Encountered the symbol "END"$/m);
			assert.match(result.plain, /^WARNING PLW-06009 db\/demo\/sources\/packages\/demo_pkg\.pks:7:1 OTHERS handler/m);
			assert.doesNotMatch(result.plain, /Successful/);
		});

		test('shows an INCOMPLETE warning at its included file, or at the file sent', async () => {
			const result = await run(compileFile, false, {}, answering(compileFile, compiled(
				{ statement_type: 'INCOMPLETE', status: 'WARNING', error_message: 'Statement at the end of db/demo/views/v.sql is not terminated', file_name: 'db/demo/views/v.sql' },
				{ statement_type: 'INCOMPLETE', status: 'WARNING', error_message: 'Statement in the file is not terminated' })));

			assert.strictEqual(result.code, 0, output(result));
			assert.match(result.plain, /^WARNING INCOMPLETE db\/demo\/views\/v\.sql:1:1 Statement at the end of db\/demo\/views\/v\.sql is not terminated$/m);
			assert.match(result.plain, /^WARNING INCOMPLETE db\/demo\/sources\/packages\/demo_pkg\.pks:1:1 Statement in the file is not terminated$/m);
		});

		test('shows the warnings and the error of a failed run, the error at its included file', async () => {
			const result = await run(compileFile, true, {}, answering(compileFile, { body: {
				success: false, code: -900, message: 'ORA-00900: invalid SQL statement',
				log_results: [
					{ statement_type: 'PROCEDURE', status: 'WARNING', error_message: 'ORA-24344: success with compilation error', user_errors: [] },
					{ statement_type: 'BLOCK_OVERRUN', status: 'ERROR', error_message: 'Anonymous block has no "/" line', file_name: 'db/demo/ddl/b.sql', user_errors: [] },
				],
			} }));

			assert.notStrictEqual(result.code, 0);
			const problems = result.plain.split('\n').filter(line => /^(ERROR|WARNING) /.test(line));
			assert.deepStrictEqual(problems, [
				`WARNING ORA-24344 ${packageSpecPath}:1:1 ORA-24344: success with compilation error`,
				'ERROR -900 db/demo/ddl/b.sql:1:1 Anonymous block has no "/" line',
			]);
		});

		test('a failed compile exits non-zero', async () => {
			const result = await run(compileFile, false, {}, answering(compileFile, { fixture: 'post-compile-error.json' }));
			assert.notStrictEqual(result.code, 0);
			assert.match(result.plain, /^ERROR ORA-00942 db\/demo\/sources\/packages\/demo_pkg\.pks:1:1 ORA-00942: table or view/m);
		});

		test('a 200 answer that is not JSON is no success', async () => {
			for (const cell of restCells) {
				const result = await run(cell, true, {}, answering(cell, { contentType: 'text/html', body: '<html>Login</html>' }));
				assert.notStrictEqual(result.code, 0, output(result));
				assert.match(result.plain, /^Login$/m);
			}
		});

		test('Compile Schemas shows the errors of the schema without failing the task', async () => {
			const result = await run(compileSchema, true, {}, answering(compileSchema, { fixture: 'post-compileschema-problems.json' }));
			assert.strictEqual(result.code, 0, output(result));
			assert.match(result.plain, /^ERROR PLS-00103 db\/demo\/sources\/packages\/demo_pkg\.pks:3:1 Encountered the symbol "END" when expecting/m);
			assert.doesNotMatch(result.plain, /Successful/);
		});

		test('Compile Schemas sends all objects and the warning setting when they are chosen', async () => {
			const result = await run(compileSchema, true, {
				DBFLOW_SQL_COMPILE_OPTION: 'true', DBFLOW_ENABLE_WARNINGS: 'ENABLE:ALL,DISABLE:(5050,6009)',
				DBFLOW_SQL_WARNING_STRING: 'WARNING', DBFLOW_SQL_WARNING_EXCLUDE: '5050,6009',
			});
			assert.strictEqual(result.code, 0, output(result));
			const headers = server.requestsTo('POST compileschema')[0].headers;
			assert.deepStrictEqual(['compile-all', 'enable-warnings', 'warning-string', 'warning-excludes'].map(name => headers[name]),
				['TRUE', 'ENABLE:ALL,DISABLE:(5050,6009)', 'WARNING', '5050,6009']);
		});

		test('Export APEX Application sends the export options', async () => {
			const result = await run(exportApp, false, { DBFLOW_EXPORT_OPTION: '-split -skipExportDate' });
			assert.strictEqual(result.code, 0, output(result));
			assert.strictEqual(server.requestsTo('POST expapp')[0].headers['export-options'], '-split -skipExportDate');
		});
	});

	suite('without jq (token-only mode, OAuth needs it)', () => {
		let bin: string;   // the tools of the system except jq

		suiteSetup(() => {
			bin = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-b-nojq-'));
			for (const dir of process.env.PATH!.split(path.delimiter).filter(d => fs.existsSync(d))) {
				for (const tool of fs.readdirSync(dir).filter(name => name !== 'jq' && !fs.existsSync(path.join(bin, name)))) {
					try {
						fs.symlinkSync(path.join(dir, tool), path.join(bin, tool));
					} catch {
						// a dangling link of the same name
					}
				}
			}
		});
		suiteTeardown(() => fs.rmSync(bin, { recursive: true, force: true }));

		const runWithoutJq = (cell: IRestCell, options: IFakeRestCompileOptions = {}) => run(cell, false, { PATH: `${curlDir}:${bin}` }, options);

		const problems: [string, IRestCell, object][] = [
			['user_errors', compileFile, { success: true, log_results: [{ status: 'WARNING', user_errors: [{ attribute: 'ERROR', typeid: 'PLS-00103', errtext: 'Encountered' }] }] }],
			['a WARNING entry without user_errors', compileFile, { success: true, log_results: [{ statement_type: 'INCOMPLETE', status: 'WARNING', error_message: 'not terminated', user_errors: [] }] }],
			['errors of Compile Schemas', compileSchema, { success: true, errors: [{ attribute: 'ERROR', typeid: 'PLS-00201', errtext: 'must be declared' }] }],
		];
		for (const [name, cell, body] of problems) {
			for (const [layout, text] of [['compact', JSON.stringify(body)], ['indented', JSON.stringify(body, null, 2)]]) {
				test(`${name} (${layout}): shows the answer and that jq is needed, and reports no success`, async () => {
					const result = await runWithoutJq(cell, answering(cell, { contentType: 'application/json', body: text }));
					assert.strictEqual(result.code, 0, output(result));
					assert.ok(result.stdout.includes(text), output(result));
					assert.match(result.plain, /jq is needed to show them as problem lines/);
					assert.doesNotMatch(result.plain, /Successful/);
				});
			}
		}

		test('a failed compile says that jq is needed', async () => {
			const result = await runWithoutJq(compileFile, answering(compileFile, { fixture: 'post-compile-error.json' }));
			assert.notStrictEqual(result.code, 0);
			assert.match(result.plain, /jq is needed to show them as problem lines/);
			assert.doesNotMatch(result.plain, /Successful/);
		});

		test('a clean compile reports success', async () => {
			const clean = { success: true, message: 'no "errors": [1], "status":"ERROR" here', errors: [], log_results: [{ status: 'SUCCESS', user_errors: [] }] };
			for (const cell of [compileFile, compileSchema]) {
				for (const options of [{}, answering(cell, { body: clean })]) {
					const result = await runWithoutJq(cell, options);
					assert.strictEqual(result.code, 0, output(result));
					assert.match(result.plain, /^Successful/m);
					assert.doesNotMatch(result.plain, /jq/);
				}
			}
		});
	});

	// #139: dbFlux.mapping.dbFolder
	test('exportSchema: exports into the db folder of the settings', async () => {
		const cell = cellNamed('exportSchema');
		const result = await run(cell, false, { DBFLOW_DB_FOLDER: 'database' });
		assert.strictEqual(result.code, 0, output(result));
		assertProjectFiles({ ...cell.files!, 'database/demo_new/sources/packages/demo_pkg.pks': 'new' });
	});

	suite('failed exports', () => {
		test('restores the application when the archive is broken', async () => {
			const result = await run(exportApp, true, {}, answering(exportApp, { contentType: 'application/zip', body: 'no zip' }));
			assert.notStrictEqual(result.code, 0, output(result));
			assertProjectFiles(exportApp.files!);
		});

		// the export scripts that unzip into a folder of the project
		for (const cell of restCells.filter(c => ['expschema', 'expstatics', 'exppluginfiles'].includes(c.endpoint))) {
			test(`${cell.name}: a readable archive without files is no error and says that nothing was found`, async () => {
				const result = await run(cell, false, {}, answering(cell, { contentType: 'application/zip', body: storedZip({}) }));
				assert.strictEqual(result.code, 0, output(result));
				assert.match(result.plain, /Nothing found to export/);
				assert.doesNotMatch(output(result), /Error detected|zipfile is empty|export done/);
				assertProjectFiles(cell.files!);
			});

			test(`${cell.name}: a broken archive or a refused export is no success and leaves the files alone`, async () => {
				for (const [answer, message] of [
					[{ contentType: 'application/zip', body: 'no zip' }, 'Error detected on unzipping the export'],
					[{ status: 400, fixture: 'rejected-401.json' }, 'Error detected on export'],
				] as const) {
					const result = await run(cell, false, {}, answering(cell, answer));
					assert.strictEqual(result.code, 1, output(result));
					assert.ok(result.plain.split('\n').includes(message), output(result));
					assert.doesNotMatch(result.plain, /export done/);
					assertProjectFiles(cell.files!);
				}
			});
		}

		test('fails when the target folder does not exist', async () => {
			const result = await run(exportApp, true, { DBFLOW_APPFOLDER: 'missing' });
			assert.notStrictEqual(result.code, 0, output(result));
		});
	});
});
