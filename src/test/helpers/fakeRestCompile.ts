import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as path from 'path';
import * as zlib from 'zlib';

import { fakesDir } from './paths';
import { storedZip } from './zip';

// Level B: a stand-in for rest_compile (Node HTTP server, one per test), written from the
// "Client contract" section of dbFlow's scripts/setup/rest_compile/readme.md (api_level 4).
// Every answer comes from a fixture in test/fakes/rest_compile/, unless a test overrides it.
// Level C, against a real rest_compile, proves the fixtures still match.

export const fixtureDir = path.join(fakesDir, 'rest_compile');

export function readFixture(name: string): any {
	return JSON.parse(fs.readFileSync(path.join(fixtureDir, name), 'utf8'));
}

// endpoints of the ORDS module /dbflow/deploy/ (readme: "Endpoints")
const jsonEndpoints: Record<string, string> = {
	compile:       'post-compile-success.json',
	impapp:        'post-impapp-success.json',
	compileschema: 'post-compileschema-success.json',
	rmstaticfile:  'post-rmstaticfile-success.json',
};
// the file an export's ZIP holds; rest_compile answers an export without any file with export-error.json instead
const zipEndpoints: Record<string, (appId: string) => string> = {
	expapp:         appId => `f${appId}/install.sql`,
	expplugin:      appId => `f${appId}.sql`,
	expstatics:     () => 'css/demo.css',
	exppluginfiles: () => 'js/demo.js',
	expschema:      () => 'sources/packages/demo_pkg.pks',
	exprest:        () => 'demo.module.sql',
};

// enable-warnings must be, as a whole, a comma-separated list of dbms_warning settings (readme: "Header names")
const warningEntry = '(ENABLE|DISABLE|ERROR):(ALL|SEVERE|PERFORMANCE|INFORMATIONAL|\\d+|\\(\\d+(,\\d+)*\\))';
const enableWarningsPattern = new RegExp(`^\\s*${warningEntry}(,${warningEntry})*\\s*$`, 'i');

export interface IFakeResponse {
	status?: number;
	contentType?: string;
	fixture?: string;          // file name in test/fakes/rest_compile/
	body?: string | Buffer | object;
	headers?: Record<string, string>;
}

export interface IFakeRestCompileOptions {
	apiLevel?: number | null;  // default 4; null answers without api_level (older than 1.1.0, counts as level 0)
	version?: string;          // default "4.0.0"
	oauth?: boolean;           // default true: an OAuth client, and every request needs the Bearer token
	basicB64?: string;         // expected REST_OAUTH_BASIC_B64 of the token request; undefined accepts any
	// the client token every request must send in x-dbflow-token. A real installation always checks it;
	// undefined turns the check off
	clientToken?: string;
	schema?: string;           // owner of rest_compile, default "DEMO" (impapp target check)
	workspace?: string;        // its APEX workspace, default "DEMO" (the workspace dbFlow creates for project demo)
	dropUnderscoreHeaders?: boolean; // like a proxy in front of ORDS (nginx default): headers with "_" never arrive
	// overrides by route: "GET compile", "POST compile", "POST token", ...; wins over every check
	responses?: Record<string, IFakeResponse>;
}

export interface IRecordedRequest {
	route: string;             // "POST compile", "POST token", "GET compile", ...
	method: string;
	url: string;
	headers: http.IncomingHttpHeaders;   // as sent by the client
	body: Buffer;
}

export interface IFakeRestCompile {
	baseUrl: string;
	sqlUrl: string;            // REST_SQL_URL: .../dbflow/deploy
	tokenUrl: string;          // REST_OAUTH_TOKEN_URL
	accessToken: string;
	requests: IRecordedRequest[];
	requestsTo(route: string): IRecordedRequest[];
	close(): Promise<void>;
}

const deployPath = '/ords/demo/dbflow/deploy/';
const tokenPath = '/ords/demo/oauth/token';

export async function startFakeRestCompile(options: IFakeRestCompileOptions = {}): Promise<IFakeRestCompile> {
	const oauth = options.oauth ?? true;
	const accessToken = readFixture('token.json').access_token as string;
	const schema = options.schema ?? 'DEMO';
	const workspace = options.workspace ?? 'DEMO';
	const requests: IRecordedRequest[] = [];

	const send = (res: http.ServerResponse, answer: IFakeResponse, userAgent = '') => {
		let body: string | Buffer;
		let contentType = answer.contentType;
		if (answer.fixture?.startsWith('ords-')) {
			// ORDS answers its own errors as a page when the user-agent is a browser's
			const page = userAgent.startsWith('Mozilla/');
			body = fs.readFileSync(path.join(fixtureDir, page ? answer.fixture.replace(/\.json$/, '.html') : answer.fixture));
			contentType = contentType ?? (page ? 'text/html' : 'application/problem+json');
		} else if (answer.fixture) {
			body = fs.readFileSync(path.join(fixtureDir, answer.fixture));
			contentType = contentType ?? 'application/json';
		} else if (Buffer.isBuffer(answer.body) || typeof answer.body === 'string') {
			body = answer.body;
		} else {
			body = JSON.stringify(answer.body ?? {});
			contentType = contentType ?? 'application/json';
		}
		res.writeHead(answer.status ?? 200, { 'Content-Type': contentType ?? 'text/plain', ...answer.headers });
		res.end(body);
	};

	const rejected = (status: 400 | 401, message: string): IFakeResponse => ({
		status, body: { ...readFixture(`rejected-${status}.json`), message },
	});

	const handle = (route: string, endpoint: string, method: string, headers: http.IncomingHttpHeaders): IFakeResponse => {
		const override = options.responses?.[route];
		if (override) {
			return override;
		}

		if (route === 'POST token') {
			const expected = options.basicB64 === undefined ? undefined : `Basic ${options.basicB64}`;
			// token-only mode: ORDS has the endpoint all the same, but no OAuth client
			if (!oauth || !String(headers.authorization ?? '').startsWith('Basic ') || (expected !== undefined && headers.authorization !== expected)) {
				return { status: 401, fixture: 'token-401.json' };
			}
			return { fixture: 'token.json' };
		}

		if (!endpoint || !(endpoint in jsonEndpoints || endpoint in zipEndpoints)) {
			return { status: 404, fixture: 'ords-404.json' };
		}
		if (method === 'GET' && endpoint !== 'compile') {
			return { status: 405, fixture: 'ords-405.json' };
		}

		// ORDS checks the OAuth privilege first, then rest_compile checks the client token
		if (oauth && headers.authorization !== `Bearer ${accessToken}`) {
			return { status: 401, fixture: 'ords-401.json' };
		}
		if (options.clientToken !== undefined && headers['x-dbflow-token'] !== options.clientToken) {
			return rejected(401, 'Invalid or missing x-dbflow-token header');
		}

		if (route === 'GET compile') {
			const info: Record<string, unknown> = { success: true, version: options.version ?? readFixture('get-compile.json').version };
			if (options.apiLevel !== null) {
				info.api_level = options.apiLevel ?? readFixture('get-compile.json').api_level;
			}
			return { body: info };
		}

		const param = (name: string) => {
			const value = headers[name] ?? headers[name.replace(/-/g, '_')];
			return Array.isArray(value) ? value[0] : value;
		};

		if (endpoint === 'compileschema') {
			const warnings = param('enable-warnings');
			if (warnings !== undefined && warnings.trim() !== '' && !enableWarningsPattern.test(warnings)) {
				return rejected(400, readFixture('rejected-400.json').message);
			}
		}

		if (endpoint === 'impapp') {
			const targetSchema = param('target-schema');
			if (targetSchema !== undefined && targetSchema.toUpperCase() !== schema.toUpperCase()) {
				return rejected(400, `target_schema ${targetSchema} is not allowed: rest_compile imports only into its own schema ${schema}`);
			}
			const targetWorkspace = param('target-workspace');
			if (targetWorkspace !== undefined && targetWorkspace.toUpperCase() !== workspace.toUpperCase()) {
				return rejected(400, `target_workspace ${targetWorkspace} is not allowed: rest_compile imports only into its own workspace ${workspace}`);
			}
		}

		if (endpoint in zipEndpoints) {
			return { contentType: 'application/zip', body: storedZip({ [zipEndpoints[endpoint](param('app-id') ?? '')]: 'exported' }) };
		}
		return { fixture: jsonEndpoints[endpoint] };
	};

	const server = http.createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on('data', chunk => chunks.push(chunk));
		req.on('end', () => {
			const method = req.method ?? 'GET';
			const urlPath = (req.url ?? '').split('?')[0];
			const endpoint = urlPath.startsWith(deployPath) ? urlPath.substring(deployPath.length) : '';
			const route = urlPath === tokenPath ? `${method} token` : `${method} ${endpoint || urlPath}`;

			requests.push({ route, method, url: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks) });

			const arrived: http.IncomingHttpHeaders = {};
			for (const [name, value] of Object.entries(req.headers)) {
				if (!(options.dropUnderscoreHeaders && name.includes('_'))) {
					arrived[name] = value;
				}
			}
			send(res, handle(route, endpoint, method, arrived), req.headers['user-agent']);
		});
	});

	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
	const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

	return {
		baseUrl,
		sqlUrl: `${baseUrl}${deployPath.replace(/\/$/, '')}`,
		tokenUrl: `${baseUrl}${tokenPath}`,
		accessToken,
		requests,
		requestsTo: (route: string) => requests.filter(r => r.route === route),
		close: () => new Promise<void>(resolve => server.close(() => resolve())),
	};
}

// entries of a ZIP payload (as sent to POST compile), read from the central directory
export function readZipEntries(zip: Buffer): { name: string, content: string }[] {
	const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
	if (eocd < 0) {
		throw new Error('not a ZIP archive');
	}
	const count = zip.readUInt16LE(eocd + 10);
	let offset = zip.readUInt32LE(eocd + 16);
	const entries: { name: string, content: string }[] = [];

	for (let i = 0; i < count; i++) {
		const method = zip.readUInt16LE(offset + 10);
		const compressedSize = zip.readUInt32LE(offset + 20);
		const nameLength = zip.readUInt16LE(offset + 28);
		const extraLength = zip.readUInt16LE(offset + 30);
		const commentLength = zip.readUInt16LE(offset + 32);
		const localOffset = zip.readUInt32LE(offset + 42);
		const name = zip.toString('utf8', offset + 46, offset + 46 + nameLength);

		const dataStart = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
		const data = zip.subarray(dataStart, dataStart + compressedSize);
		entries.push({ name, content: (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8') });

		offset += 46 + nameLength + extraLength + commentLength;
	}
	return entries;
}
