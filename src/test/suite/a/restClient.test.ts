import * as assert from 'assert';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as tls from 'tls';
import * as zlib from 'zlib';

import { getRestServerInfo, requireRestServer } from '../../../helper/RestApiUtils';
import { noProxyMatches, parseProxyUrl, restRequest } from '../../../helper/RestHttp';
import { IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { withEnvironment } from '../../helpers/environment';
import { IFakeProxy, startFakeProxy } from '../../helpers/fakeProxy';
import { IFakeResponse, IFakeRestCompile, IFakeRestCompileOptions, startFakeRestCompile } from '../../helpers/fakeRestCompile';
import { IFakeSocksProxy, ISocksRequest, startFakeSocksProxy } from '../../helpers/fakeSocksProxy';
import { createTestCertificate, ITestCertificate, startTlsProxy, startTlsServer } from '../../helpers/fakeTls';
import { resetCompileTaskStore } from '../../helpers/testProject';

// Level A of dbFlux's own requests to rest_compile (#30): the "Client contract" of dbFlow's rest_compile readme,
// against the fake rest_compile. The shell scripts have their own tests (b/restLib.test.ts, b/restScripts.test.ts).

const clientToken = 'client-token-value';
const basicB64 = 'Y2xpZW50OnNlY3JldA==';

// what rest_curl of dist/shell/_rest_lib.sh sends with every request
const browserHeaders = {
	'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
	'accept-language': 'en-US,en;q=0.9',
	'sec-fetch-dest': 'document',
	'sec-fetch-mode': 'navigate',
	'sec-fetch-site': 'none',
	'sec-fetch-user': '?1',
};

suite('Level A: REST client (#30)', function () {
	this.timeout(10000);

	const open: { close(): Promise<void> }[] = [];
	let environment: ReturnType<typeof withEnvironment>;

	setup(() => {
		resetCompileTaskStore();
		environment = withEnvironment({ REST_HEADER_TEST: undefined, no_proxy: undefined, NO_PROXY: undefined });
	});
	teardown(async () => {
		environment.dispose();
		resetCompileTaskStore();
		await Promise.all(open.splice(0).map(server => server.close()));
	});

	async function serve(options: IFakeRestCompileOptions = {}): Promise<IFakeRestCompile> {
		const server = await startFakeRestCompile({ clientToken, basicB64, ...options });
		open.push(server);
		return server;
	}

	async function proxyTo(server: IFakeRestCompile): Promise<IFakeProxy> {
		const proxy = await startFakeProxy(server.baseUrl);
		open.push(proxy);
		return proxy;
	}

	function infos(server: IFakeRestCompile, overrides: Partial<IProjectInfos> = {}): IProjectInfos {
		return {
			dbConnMode: 'REST', restSqlUrl: server.sqlUrl, restOauthTokenUrl: server.tokenUrl, dbAppPwd: basicB64,
			restUsesOauth: true, restClientToken: clientToken, restAllowHttp: true, restProxy: undefined, ...overrides,
		} as IProjectInfos;
	}

	const routes = (server: IFakeRestCompile) => server.requests.map(r => r.route);

	async function failure(run: Promise<unknown>): Promise<string> {
		const error = await run.then(() => undefined, e => e);
		assert.ok(error instanceof Error, 'expected an error');
		return error.message;
	}

	suite('the answer of GET compile', () => {
		for (const apiLevel of [4, 5]) {
			test(`api_level ${apiLevel} is accepted`, async () => {
				const server = await serve({ apiLevel, version: '4.0.0' });
				assert.deepStrictEqual(await requireRestServer(infos(server)), { apiLevel, version: '4.0.0' });
			});
		}

		for (const [apiLevel, reported] of [[3, 3], [null, 0]] as const) {
			test(`api_level ${apiLevel} is too old: the upgrade message`, async () => {
				const message = await failure(requireRestServer(infos(await serve({ apiLevel, version: '1.3.0' }))));
				assert.match(message, new RegExp(`api_level ${reported}\\b.*needs api_level 4 or higher`));
				assert.match(message, /install script/);
				assert.doesNotMatch(message, /credentials|v1\.1/);
			});
		}

		const rejections: [string, IFakeResponse][] = [
			['401 of rest_compile', { status: 401, fixture: 'rejected-401.json' }],
			['401 of ORDS', { status: 401, fixture: 'ords-401.json' }],
			['403 page of a proxy', { status: 403, contentType: 'text/html', body: '<h1>Access Denied</h1>' }],
		];
		for (const [name, answer] of rejections) {
			for (const oauth of [true, false]) {
				test(`${name}, ${oauth ? 'OAuth' : 'token-only'}: a credentials error`, async () => {
					const server = await serve({ oauth, responses: { 'GET compile': answer } });
					const message = await failure(requireRestServer(infos(server, { restUsesOauth: oauth })));
					assert.match(message, new RegExp(`rejected the credentials \\(HTTP ${answer.status}\\)`));
					assert.match(message, /REST_CLIENT_TOKEN/);
					// a rejection of rest_compile says which credential it misses
					assert.strictEqual(message.includes('Invalid or missing x-dbflow-token header'), answer.fixture === 'rejected-401.json');
					assert.strictEqual(message.includes('REST_OAUTH_BASIC_B64'), oauth);
					assert.doesNotMatch(message, /api_level/);
				});
			}
		}

		const unexpected: [string, IFakeResponse, RegExp][] = [
			['404 of ORDS', { status: 404, fixture: 'ords-404.json' }, /HTTP 404\): Not Found HTTP Status Code: 404/],
			['500 page', { status: 500, contentType: 'text/html', body: '<h1>Oops</h1>' }, /HTTP 500\): Oops$/],
			['200 without JSON', { contentType: 'text/html', body: '<h1>Login</h1>' }, /HTTP 200\): Login$/],
			['200 with success:false', { body: { success: false, message: 'package is invalid', api_level: 4 } }, /package is invalid/],
			['200 without success', { body: { api_level: 4 } }, /"api_level":4/],
			['200 with JSON null', { body: 'null' }, /HTTP 200.*null/],
			['201 with success:true', { status: 201, body: { success: true, api_level: 4 } }, /HTTP 201/],
			['a redirect', { status: 302, body: 'moved' }, /HTTP 302.*moved/],
			['an empty answer', { status: 502, body: '' }, /HTTP 502/],
		];
		for (const [name, answer, shown] of unexpected) {
			test(`${name}: stops and shows the answer`, async () => {
				const message = await failure(getRestServerInfo(infos(await serve({ responses: { 'GET compile': answer } }))));
				assert.match(message, shown);
				assert.doesNotMatch(message, /credentials|install script/);
			});
		}

		test('no answer in time: stops the request', async () => {
			const silent = http.createServer(() => undefined);
			await new Promise<void>(resolve => silent.listen(0, '127.0.0.1', () => resolve()));
			try {
				const url = `http://127.0.0.1:${(silent.address() as AddressInfo).port}/compile`;
				await assert.rejects(restRequest(url, { method: 'GET', headers: {}, timeoutMs: 100, label: 'Request' }), /Request timed out after 0.1s/);
			} finally {
				silent.closeAllConnections();
				silent.close();
			}
		});

		test('no connection: the reason, without the upgrade message', async () => {
			const server = await startFakeRestCompile();
			await server.close();
			assert.match(await failure(getRestServerInfo(infos(server, { restUsesOauth: false }))), /ECONNREFUSED/);
		});
	});

	suite('credentials and headers', () => {
		test('OAuth: the client token goes to rest_compile with the Bearer token, not to the token endpoint', async () => {
			const server = await serve();
			await getRestServerInfo(infos(server));

			assert.deepStrictEqual(routes(server), ['POST token', 'GET compile']);
			const [token, compile] = server.requests.map(r => r.headers);
			assert.deepStrictEqual([token.authorization, token['x-dbflow-token']], [`Basic ${basicB64}`, undefined]);
			assert.deepStrictEqual([compile.authorization, compile['x-dbflow-token']], [`Bearer ${server.accessToken}`, clientToken]);
			assert.strictEqual(server.requests[0].body.toString(), 'grant_type=client_credentials');
		});

		test('token-only: no token request and no bearer token, even with a token URL and an API key', async () => {
			const server = await serve({ oauth: false });
			await getRestServerInfo(infos(server, { restUsesOauth: false }));

			assert.deepStrictEqual(routes(server), ['GET compile']);
			assert.deepStrictEqual([server.requests[0].headers.authorization, server.requests[0].headers['x-dbflow-token']], [undefined, clientToken]);
		});

		test('every request sends the browser headers of the shell scripts and accepts a compressed answer', async () => {
			const body = zlib.gzipSync(JSON.stringify({ success: true, api_level: 4, version: 'zipped' }));
			const server = await serve({ responses: { 'GET compile': { body, contentType: 'application/json', headers: { 'Content-Encoding': 'gzip' } } } });
			assert.strictEqual((await getRestServerInfo(infos(server))).version, 'zipped');

			assert.strictEqual(server.requests.length, 2);
			for (const { headers, route } of server.requests) {
				for (const [name, value] of Object.entries(browserHeaders)) {
					assert.strictEqual(headers[name], value, `${route} ${name}`);
				}
				assert.match(String(headers['accept-encoding']), /gzip/, route);
			}
		});

		test('REST_HEADER_* variables are sent to rest_compile, like the scripts do', async () => {
			const server = await serve();
			process.env.REST_HEADER_TEST = 'x-gateway-key: gateway-value';
			await getRestServerInfo(infos(server));
			assert.deepStrictEqual(server.requests.map(r => r.headers['x-gateway-key']), [undefined, 'gateway-value']);
		});

		test('a rejected OAuth client is a credentials error', async () => {
			const server = await serve();
			const message = await failure(getRestServerInfo(infos(server, { dbAppPwd: 'd3Jvbmc6Y2xpZW50' })));
			assert.match(message, /rejected the credentials \(HTTP 401\).*REST_OAUTH_BASIC_B64/);
			assert.deepStrictEqual(routes(server), ['POST token']);
		});

		test('any other answer of the token endpoint is shown', async () => {
			const server = await serve({ responses: { 'POST token': { status: 503, body: 'maintenance' } } });
			assert.match(await failure(getRestServerInfo(infos(server))), /HTTP 503.*maintenance/);
		});
	});

	suite('stops before any request', () => {
		const refusals: [string, Partial<IProjectInfos>, RegExp][] = [
			['without a client token', { restClientToken: undefined }, /REST_CLIENT_TOKEN/],
			['without a client token in token-only mode', { restClientToken: '', restUsesOauth: false }, /REST_CLIENT_TOKEN/],
			['with http:// not allowed', { restAllowHttp: false }, /REST_SQL_URL uses http:\/\/.*REST_ALLOW_HTTP=TRUE/],
			['with a http:// token URL not allowed', { restAllowHttp: false, restSqlUrl: 'https://rest.example/deploy' }, /REST_OAUTH_TOKEN_URL uses http:\/\/.*REST_ALLOW_HTTP=TRUE/],
			['with a line break in the client token', { restClientToken: 'client\ntoken' }, /REST_CLIENT_TOKEN holds a line break/],
			['with a line break in the Basic B64', { dbAppPwd: 'basic\r\nvalue' }, /REST_OAUTH_BASIC_B64 holds a line break/],
			['with a proxy scheme it does not support', { restProxy: 'ftp://user:proxy-pwd@proxy.example' }, /REST_PROXY uses ftp:/],
		];
		for (const [name, overrides, expected] of refusals) {
			test(name, async () => {
				const server = await serve();
				const message = await failure(getRestServerInfo(infos(server, overrides)));
				assert.match(message, expected);
				assert.doesNotMatch(message, /client\ntoken|basic|proxy-pwd/);
				assert.deepStrictEqual(server.requests, []);
			});
		}

		test('the scheme is compared without case', async () => {
			const server = await serve();
			const message = await failure(getRestServerInfo(infos(server, { restAllowHttp: false, restSqlUrl: server.sqlUrl.replace('http', 'HtTp') })));
			assert.match(message, /REST_ALLOW_HTTP/);
			assert.deepStrictEqual(server.requests, []);
		});

		test('token-only mode does not look at the token URL', async () => {
			const message = await failure(getRestServerInfo(infos(await serve(), { restAllowHttp: false, restUsesOauth: false, restSqlUrl: 'https://127.0.0.1:1/deploy' })));
			assert.doesNotMatch(message, /REST_ALLOW_HTTP/);
		});
	});

	// The hosts are no localhost: with VS Code's default http.proxySupport (override) an agent of an extension is
	// only used for localhost, so a proxy test against 127.0.0.1 would pass without REST_PROXY being used elsewhere.
	suite('REST_PROXY', () => {
		const behindProxy = (server: IFakeRestCompile) => ({
			restSqlUrl: server.sqlUrl.replace(server.baseUrl, 'http://rest.example'),
			restOauthTokenUrl: server.tokenUrl.replace(server.baseUrl, 'http://rest.example'),
		});

		test('every request goes through the proxy, with its credentials', async () => {
			const server = await serve();
			const proxy = await proxyTo(server);
			await getRestServerInfo(infos(server, { ...behindProxy(server), restProxy: proxy.url.replace('://', '://user:p%40ss@') }));

			assert.deepStrictEqual(proxy.requests.map(r => r.replace(/^(\w+ http:\/\/rest\.example)(:80)?\/.*\/(\w+)$/, '$1 $3')),
				['POST http://rest.example token', 'GET http://rest.example compile']);
			assert.deepStrictEqual(proxy.authorizations, Array(2).fill(`Basic ${Buffer.from('user:p@ss').toString('base64')}`));
			assert.deepStrictEqual(routes(server), ['POST token', 'GET compile']);
		});

		test('a proxy without a scheme is a http:// proxy', async () => {
			const server = await serve();
			const proxy = await proxyTo(server);
			await getRestServerInfo(infos(server, { ...behindProxy(server), restProxy: proxy.url.replace('http://', '') }));
			assert.strictEqual(proxy.requests.length, 2);
		});

		test('an https:// server is reached through a tunnel, the credentials stay out of the CONNECT', async () => {
			const server = await serve();
			const proxy = await proxyTo(server);
			const message = await failure(getRestServerInfo(infos(server, { restSqlUrl: 'https://rest.example/deploy', restUsesOauth: false, restProxy: proxy.url })));
			assert.deepStrictEqual(proxy.requests, ['CONNECT rest.example:443']);
			assert.match(message, /HTTP 403/);
			assert.deepStrictEqual(server.requests, []);
		});
	});

	// each expectation is what curl 8.7.1 and 8.24.0 do with the same --proxy
	suite('REST_PROXY takes what curl --proxy takes', () => {
		const socksCases: [string, string, Omit<ISocksRequest, 'port'>][] = [
			['socks4:// resolves the host itself', 'socks4://user@', { version: 4, host: '127.0.0.1', user: 'user' }],
			['socks4a:// leaves the host to the proxy', 'socks4a://', { version: 4, host: 'localhost' }],
			['socks:// is socks4://', 'socks://', { version: 4, host: '127.0.0.1' }],
			['socks5h:// leaves the host to the proxy', 'socks5h://', { version: 5, host: 'localhost' }],
			['the credentials are decoded, the scheme has no case', 'SOCKS5H://user:p%40ss@', { version: 5, host: 'localhost', user: 'user', password: 'p@ss' }],
		];
		async function socksTo(targetUrl: string): Promise<IFakeSocksProxy> {
			const proxy = await startFakeSocksProxy(Number(new URL(targetUrl).port));
			open.push(proxy);
			return proxy;
		}

		for (const [name, prefix, expected] of socksCases) {
			test(name, async () => {
				const server = await serve();
				const proxy = await socksTo(server.baseUrl);
				const url = (value: string) => value.replace(server.baseUrl, 'http://localhost');
				await getRestServerInfo(infos(server, { restSqlUrl: url(server.sqlUrl), restOauthTokenUrl: url(server.tokenUrl), restProxy: prefix + proxy.address }));

				assert.deepStrictEqual(proxy.requests, Array(2).fill({ ...expected, port: 80 }));
				assert.deepStrictEqual(routes(server), ['POST token', 'GET compile']);
			});
		}

		test('socks5:// resolves the host itself', async () => {
			const server = await serve({ oauth: false });
			const proxy = await socksTo(server.baseUrl);
			await getRestServerInfo(infos(server, { restUsesOauth: false, restSqlUrl: server.sqlUrl.replace(server.baseUrl, 'http://localhost'), restProxy: `socks5://${proxy.address}` }));
			// localhost may be 127.0.0.1 or ::1
			assert.match(proxy.requests[0].host, /^(127\.0\.0\.1|ipv6:0{31}1)$/);
		});

		for (const [proxy, port] of [
			['proxy.example', '1080'], ['user:pw@proxy.example', '1080'], ['http://proxy.example', '1080'], ['http://proxy.example/', '1080'],
			['http://user:80@proxy.example', '1080'], ['socks5h://proxy.example', '1080'], ['socks4://[::1]', '1080'], ['https://proxy.example', '443'],
			['http://proxy.example:80', '80'], ['proxy.example:3128', '3128'], ['socks5://proxy.example:1081', '1081'], ['https://proxy.example:8443', '8443'],
		]) {
			test(`${proxy} is reached at port ${port}`, () => {
				const url = parseProxyUrl(proxy);
				// a URL object leaves out the default port of its scheme
				assert.strictEqual(url.port || { 'http:': '80', 'https:': '443' }[url.protocol], port);
			});
		}
	});

	suite('NO_PROXY', () => {
		const matches: [string, string, boolean][] = [
			['www.rest.example', 'rest.example', true],
			['www.rest.example', '.rest.example', true],
			['rest.example', '.rest.example', true],
			['rest.example.', 'REST.example', true],
			['rest.example', 'rest.example.', true],
			['www.rest.example', 'other, rest.example', true],
			['www.rest.example', ',,rest.example', true],
			['www.rest.example', '*', true],
			['www.rest.example', 'other,*', false],
			['www.rest.example', '*.example', false],
			['www.rest.example', 'est.example', false],
			['www.rest.example', '..rest.example', false],
			['rest.example', 'rest.example:80', false],
			['rest.example', '', false],
			['127.0.0.1', '127.0.0.1', true],
			['127.0.0.1', '127.0.0.0/8', true],
			['127.0.0.1', '127.0.0.2/31', false],
			['127.0.0.1', '0.0.1', false],
			['127.0.0.1', '127.0.0.1/33', false],
			['127.0.0.1', 'localhost', false],
			['[::1]', '::1', true],
			['[::1]', '::/64', true],
			['[::1]', '[::1]', false],
		];
		for (const [host, list, expected] of matches) {
			test(`"${list}" ${expected ? 'matches' : 'does not match'} ${host}`, () => {
				assert.strictEqual(noProxyMatches(host, list), expected);
			});
		}

		for (const [name, environmentValues, proxied] of [
			['NO_PROXY', { NO_PROXY: '127.0.0.1' }, false],
			['no_proxy', { no_proxy: '127.0.0.1' }, false],
			['no_proxy wins over NO_PROXY', { no_proxy: 'other', NO_PROXY: '127.0.0.1' }, true],
			['an empty no_proxy leaves it to NO_PROXY', { no_proxy: '', NO_PROXY: '127.0.0.1' }, false],
		] as const) {
			test(`${name}: the request ${proxied ? 'uses' : 'skips'} REST_PROXY`, async () => {
				const server = await serve();
				const proxy = await proxyTo(server);
				Object.assign(process.env, environmentValues);
				await getRestServerInfo(infos(server, { restProxy: proxy.url }));
				assert.strictEqual(proxy.requests.length, proxied ? 2 : 0);
				assert.strictEqual(server.requests.length, 2);
			});
		}
	});

	// A company proxy that inspects TLS signs with its own CA, which is only in the certificate store of the system.
	suite('certificates behind REST_PROXY', () => {
		let certificate: ITestCertificate;
		let targetPort: number;
		const original = tls.getCACertificates;
		const tlsModule = require('tls');

		suiteSetup(() => { certificate = createTestCertificate(); });
		setup(async () => {
			const target = await startTlsServer(certificate);
			open.push(target);
			targetPort = target.port;
		});
		teardown(() => { tlsModule.getCACertificates = original; });

		const systemTrustsTestCa = () => {
			tlsModule.getCACertificates = (type?: 'default' | 'system') => type === 'system' ? [certificate.cert] : original(type);
		};
		const requestThrough = (proxy: string) => restRequest('https://rest.example/', { method: 'GET', headers: {}, proxy, timeoutMs: 5000, label: 'Request' });

		const proxies: [string, () => Promise<string>][] = [
			['https://', async () => {
				const proxy = await startTlsProxy(certificate, targetPort);
				open.push(proxy);
				return `https://127.0.0.1:${proxy.port}`;
			}],
			['socks5h://', async () => {
				const proxy = await startFakeSocksProxy(targetPort);
				open.push(proxy);
				return `socks5h://${proxy.address}`;
			}],
			['http://', async () => {
				const proxy = await startFakeProxy(`http://127.0.0.1:${targetPort}`, { tunnel: true });
				open.push(proxy);
				return proxy.url;
			}],
		];
		for (const [scheme, start] of proxies) {
			test(`${scheme} proxy: a CA of the system is trusted`, async () => {
				systemTrustsTestCa();
				assert.deepStrictEqual(await requestThrough(await start()), { status: 200, body: 'over TLS' });
			});

			test(`${scheme} proxy: an unknown CA is refused`, async () => {
				await assert.rejects(requestThrough(await start()), /self.signed certificate|unable to verify/i);
			});
		}

		test('a host in NO_PROXY: a CA of the system is trusted', async () => {
			systemTrustsTestCa();
			process.env.NO_PROXY = '127.0.0.1';
			const answer = await restRequest(`https://127.0.0.1:${targetPort}/`, { method: 'GET', headers: {}, proxy: 'http://127.0.0.1:1', timeoutMs: 5000, label: 'Request' });
			assert.strictEqual(answer.body, 'over TLS');
		});

		test('without tls.getCACertificates the certificates of Node.js still apply', async () => {
			tlsModule.getCACertificates = undefined;
			await assert.rejects(requestThrough(await proxies[2][1]()), /self.signed certificate|unable to verify/i);
		});

		test('the CAs of the system are readable in this VS Code', () => {
			assert.ok(original('system').length > 0);
		});
	});

	suite('no secret in a message', () => {
		test('an answer or an error that repeats the secrets is masked', async () => {
			const token = 'fake-access-token';
			const echo = `headers: Bearer ${token} ${clientToken} ${basicB64} proxy-pwd`;
			const server = await serve({ responses: { 'GET compile': { status: 500, body: echo } } });
			const proxy = await proxyTo(server);
			const error = await getRestServerInfo(infos(server, { restProxy: proxy.url.replace('://', '://user:proxy-pwd@') })).then(() => undefined, e => e);
			const shown = `${error.message}\n${error.detail}\n${error.stack}`;
			assert.match(shown, /headers: Bearer/);
			for (const secret of [token, clientToken, basicB64, 'proxy-pwd']) {
				assert.ok(!shown.includes(secret), `${secret} in ${shown}`);
			}
		});

		test('a password in REST_SQL_URL is masked', async () => {
			const server = await serve({ apiLevel: 3 });
			const message = await failure(requireRestServer(infos(server, { restSqlUrl: server.sqlUrl.replace('://', '://user:url-pwd@') })));
			assert.ok(!message.includes('url-pwd'), message);
		});

		test('a token answer without access_token does not show what it holds', async () => {
			const server = await serve({ responses: { 'POST token': { body: { id_token: 'other-secret' } } } });
			const message = await failure(getRestServerInfo(infos(server)));
			assert.match(message, /access_token/);
			assert.doesNotMatch(message, /other-secret/);
		});
	});

	suite('the cached answer', () => {
		test('is reused for the same settings', async () => {
			const server = await serve();
			await getRestServerInfo(infos(server));
			await getRestServerInfo(infos(server));
			assert.deepStrictEqual(routes(server), ['POST token', 'GET compile']);
		});

		const changes: [string, (server: IFakeRestCompile) => Partial<IProjectInfos>][] = [
			['client token', () => ({ restClientToken: 'other-token' })],
			['Basic B64', () => ({ dbAppPwd: 'b3RoZXI6Y2xpZW50' })],
			['mode', () => ({ restUsesOauth: false })],
			['token URL', server => ({ restOauthTokenUrl: `${server.tokenUrl}?other` })],
			['REST URL', server => ({ restSqlUrl: server.sqlUrl.replace('127.0.0.1', 'localhost') })],
			['proxy', () => ({ restProxy: 'http://127.0.0.1:1' })],
			['http permission', () => ({ restAllowHttp: false })],
		];
		for (const [name, change] of changes) {
			test(`is not reused with another ${name}`, async () => {
				const server = await serve({ clientToken: undefined, basicB64: undefined });
				await getRestServerInfo(infos(server));
				const before = server.requests.length;
				const changed = await getRestServerInfo(infos(server, change(server))).then(() => 'answered', () => 'failed');
				// a changed proxy or permission can't reach the server at all
				assert.ok(changed === 'failed' || server.requests.length > before, changed);
			});
		}

		test('is not reused for another API key entered at the prompt', async () => {
			const server = await serve();
			CompileTaskStore.getInstance().appPwd = basicB64;
			await getRestServerInfo(infos(server, { dbAppPwd: undefined }));
			CompileTaskStore.getInstance().appPwd = 'd3Jvbmc6Y2xpZW50';
			assert.match(await failure(getRestServerInfo(infos(server, { dbAppPwd: undefined }))), /credentials/);
		});

		test('a failure and an answer below the minimum are asked again', async () => {
			const options: IFakeRestCompileOptions = { responses: { 'GET compile': { status: 500, body: 'down' } }, clientToken, basicB64 };
			// passed as it is, so the test can change the answers
			const server = await startFakeRestCompile(options);
			open.push(server);
			await failure(getRestServerInfo(infos(server)));
			options.responses!['GET compile'] = { body: { success: true, version: '1.3.0', api_level: 3 } };
			await failure(requireRestServer(infos(server)));
			options.responses!['GET compile'] = { fixture: 'get-compile.json' };
			assert.strictEqual((await requireRestServer(infos(server))).apiLevel, 4);
		});
	});
});
