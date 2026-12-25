import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import { IScriptResult, runSnapshotScript } from '../../helpers/environmentSnapshot';
import { IFakeResponse, IFakeRestCompile, IFakeRestCompileOptions, startFakeRestCompile } from '../../helpers/fakeRestCompile';
import { packageSpecPath, packageSpecSource } from '../../helpers/fixtureProjects';
import { shellDir } from '../../helpers/paths';
import { createScriptProject } from '../../helpers/testProject';
import { storedZip } from '../../helpers/zip';

// Level B: every REST script against the fake rest_compile, in OAuth and in token-only mode.
// The rules come from the "Client contract" section of dbFlow's scripts/setup/rest_compile/readme.md.

// characters a curl config file would interpret, if the scripts didn't escape them
const clientToken = 'client "token" \\n $HOME';
const basicB64 = Buffer.from('fake-client:fake-secret').toString('base64');

interface IRestScript {
	script: string;
	endpoint: string;
	env: Record<string, string>;
	files?: Record<string, string>;
	params: Record<string, string>;        // the parameter headers the endpoint must get
	zip?: Record<string, string>;          // export: the content of the answer ...
	exported?: Record<string, string>;     // ... and the files the project holds afterwards
}

const pluginPath = 'plugin/f100/DEMO.REGION';

const restScripts: IRestScript[] = [
	{
		script: 'rest_compile.sh', endpoint: 'compile',
		env: { DBFLOW_FILE: packageSpecPath, DBFLOW_WSPACE: packageSpecPath },
		files: { [packageSpecPath]: packageSpecSource },
		params: { 'file-name': packageSpecPath },
	},
	{
		script: 'rest_compile_schema.sh', endpoint: 'compileschema',
		env: {
			DBFLOW_SQL_COMPILE_OPTION: 'true', DBFLOW_DB_FOLDER: 'db', DBFLOW_ENABLE_WARNINGS: 'ENABLE:ALL,DISABLE:(5050,6009)',
			DBFLOW_SQL_WARNING_STRING: 'WARNING', DBFLOW_SQL_WARNING_EXCLUDE: '5050,6009',
		},
		params: {
			'compile-all': 'TRUE', 'db-folder': 'db', 'enable-warnings': 'ENABLE:ALL,DISABLE:(5050,6009)',
			'warning-string': 'WARNING', 'warning-excludes': '5050,6009',
		},
	},
	{
		script: 'rest_export_app.sh', endpoint: 'expapp',
		env: { DBFLOW_APPID: '100', DBFLOW_APPFOLDER: 'apex', DBFLOW_EXPORT_OPTION: '-split -skipExportDate' },
		files: { 'apex/f100/install.sql': 'old' },
		params: { 'app-id': '100', 'export-options': '-split -skipExportDate' },
		zip: { 'f100/install.sql': 'new' }, exported: { 'apex/f100/install.sql': 'new' },
	},
	{
		script: 'rest_export_plug.sh', endpoint: 'expplugin',
		env: { DBFLOW_APPID: 'f100', DBFLOW_PLGFOLDER: 'plugin', DBFLOW_PLGID: 'DEMO.REGION' },
		files: { [`${pluginPath}/demo_region.sql`]: 'old' },
		params: { 'app-id': '100', 'plugin-name': 'DEMO.REGION' },
		zip: { 'f100.sql': 'new' }, exported: { [`${pluginPath}/demo_region.sql`]: 'new' },
	},
	{
		script: 'rest_export_plugin_files.sh', endpoint: 'exppluginfiles',
		env: { DBFLOW_EXP_APP_ID: '100', DBFLOW_EXP_PLG_ID: 'DEMO.REGION', DBFLOW_EXP_FNAME: 'js/region.js', DBFLOW_EXP_PATH: `${pluginPath}/src` },
		files: { [`${pluginPath}/src/js/region.js`]: 'old' },
		params: { 'app-id': '100', 'plugin-name': 'DEMO.REGION', 'file-name': 'js/region.js' },
		zip: { 'js/region.js': 'new' }, exported: { [`${pluginPath}/src/js/region.js`]: 'new' },
	},
	{
		script: 'rest_export_static_files.sh', endpoint: 'expstatics',
		env: { DBFLOW_EXP_APP_ID: '100', DBFLOW_EXP_FNAME: 'css/app.css', DBFLOW_EXP_PATH: 'static/f100/src' },
		files: { 'static/f100/src/css/app.css': 'old' },
		params: { 'app-id': '100', 'file-name': 'css/app.css' },
		zip: { 'css/app.css': 'new' }, exported: { 'static/f100/src/css/app.css': 'new' },
	},
	{
		script: 'rest_export_schema.sh', endpoint: 'expschema',
		env: {
			DBFLOW_SCHEMA: 'demo', DBFLOW_SCHEMA_NEW: 'demo', DBFLOW_EXP_FOLDER: 'tables', DBFLOW_EXP_FNAME: 'emp.sql',
			DBFLOW_EXP_GRANTS_W_OBJ: 'true',
		},
		files: { 'db/demo/tables/emp.sql': 'old' },
		params: { 'grants-with-object': 'true', folder: 'tables', 'file-name': 'emp.sql' },
		zip: { 'tables/emp.sql': 'new' }, exported: { 'db/demo/tables/emp.sql': 'new' },
	},
	{
		script: 'rest_export_rest.sh', endpoint: 'exprest',
		env: { DBFLOW_RESTMODULE: 'demo', DBFLOW_MODULEFOLDER: 'rest/modules' },
		files: { 'rest/modules/demo/demo.module.sql': 'old' },
		params: { 'module-name': 'demo' },
		zip: { 'demo.module.sql': 'new' }, exported: { 'rest/modules/demo/demo.module.sql': 'new' },
	},
	{
		script: 'rest_remove_static_file.sh', endpoint: 'rmstaticfile',
		env: { DBFLOW_EXP_APP_ID: '100', DBFLOW_EXP_FNAME: 'css/app.css', DBFLOW_EXP_FEXT: 'css' },
		params: { 'app-id': '100', 'file-name': 'css/app.css', 'file-ext': 'css' },
	},
];
const compileFile = restScripts[0];
const compileSchema = restScripts[1];
const exportApp = restScripts[2];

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

	async function run(cell: IRestScript, oauth: boolean, env: Record<string, string> = {}, options: IFakeRestCompileOptions = {}): Promise<IScriptResult> {
		await disposeRun();
		const route = `POST ${cell.endpoint}`;
		server = await startFakeRestCompile({
			oauth, basicB64, clientToken, dropUnderscoreHeaders: true, ...options,
			responses: { ...(cell.zip ? { [route]: { contentType: 'application/zip', body: storedZip(cell.zip) } } : {}), ...options.responses },
		});
		project = createScriptProject(cell.files ?? {});
		return runSnapshotScript({ cell: cell.script, script: cell.script, env: {} }, {}, {
			cwd: project,
			env: {
				PATH: `${curlDir}:${process.env.PATH}`,
				DBFLOW_COLOR_ON: 'true',
				DBFLOW_REST_SQL_URL: server.sqlUrl,
				DBFLOW_REST_APP_SCHEMA: 'DEMO',
				// token-only: neither a token URL nor a Basic credential
				DBFLOW_REST_OAUTH_TOKEN_URL: oauth ? server.tokenUrl : '',
				DBFLOW_DBPASS: oauth ? basicB64 : '',
				DBFLOW_REST_USES_OAUTH: oauth ? 'TRUE' : 'FALSE',
				DBFLOW_REST_CLIENT_TOKEN: clientToken,
				DBFLOW_REST_ALLOW_HTTP: 'TRUE',
				DBFLOW_REST_PROXY: '',
				...cell.env,
				...env,
			},
		});
	}

	const answering = (cell: IRestScript, answer: IFakeResponse): IFakeRestCompileOptions => ({ responses: { [`POST ${cell.endpoint}`]: answer } });
	const output = (result: IScriptResult) => `exit ${result.code}\n${result.stdout}\n${result.stderr}`;

	const assertProjectFiles = (files: Record<string, string>) => {
		for (const [file, content] of Object.entries(files)) {
			assert.strictEqual(fs.readFileSync(path.join(project, file), 'utf8'), content, file);
		}
	};

	test('every rest_*.sh script has a case here', () => {
		assert.deepStrictEqual(restScripts.map(cell => cell.script).sort(),
			fs.readdirSync(shellDir).filter(file => /^rest_.*\.sh$/.test(file)).sort());
	});

	for (const cell of restScripts) {
		for (const { auth, oauth } of authModes) {
			suite(`${cell.script} / ${auth}`, () => {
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
					for (const [name, value] of Object.entries(cell.params)) {
						assert.strictEqual(headers[name], value, name);
					}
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
			for (const cell of restScripts) {
				const result = await run(cell, true, {}, { basicB64: 'b3RoZXI6Y2xpZW50' });
				assert.notStrictEqual(result.code, 0, output(result));
				assert.match(result.plain, /invalid_client/);
				assert.deepStrictEqual(server.requests.map(r => r.route), ['POST token']);
				assertProjectFiles(cell.files ?? {});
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
			for (const cell of restScripts) {
				const result = await run(cell, true, {}, answering(cell, { contentType: 'text/html', body: '<html>Login</html>' }));
				assert.notStrictEqual(result.code, 0, output(result));
				assert.match(result.plain, /^Login$/m);
			}
		});

		test('Compile Schemas shows the errors of the schema without failing the task', async () => {
			const result = await run(compileSchema, true, {}, answering(compileSchema, { body: { success: true, errors: [
				{ attribute: 'ERROR', typeid: 'PLS-00201', fileinfo: 'db/demo/sources/packages/a.pkb:3:5', errtext: 'identifier must be declared' },
			] } }));
			assert.strictEqual(result.code, 0, output(result));
			assert.match(result.plain, /^ERROR PLS-00201 db\/demo\/sources\/packages\/a\.pkb:3:5 identifier must be declared$/m);
			assert.doesNotMatch(result.plain, /Successful/);
		});

		test('Compile Schemas forwards the warning setting, and none when warnings are off', async () => {
			const result = await run(compileSchema, true, { DBFLOW_ENABLE_WARNINGS: '' });
			assert.strictEqual(result.code, 0, output(result));
			assert.ok(!server.requestsTo('POST compileschema')[0].headers['enable-warnings']);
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

		const runWithoutJq = (cell: IRestScript, options: IFakeRestCompileOptions = {}) => run(cell, false, { PATH: `${curlDir}:${bin}` }, options);

		const problems: [string, IRestScript, object][] = [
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

	suite('failed exports', () => {
		test('restores the application when the archive is broken', async () => {
			const result = await run(exportApp, true, {}, answering(exportApp, { contentType: 'application/zip', body: 'no zip' }));
			assert.notStrictEqual(result.code, 0, output(result));
			assertProjectFiles(exportApp.files!);
		});

		// the export scripts that unzip into a folder of the project
		for (const cell of restScripts.filter(c => ['expschema', 'expstatics', 'exppluginfiles'].includes(c.endpoint))) {
			test(`${cell.script}: a broken archive or a refused export is no success and leaves the files alone`, async () => {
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
