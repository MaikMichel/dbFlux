import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as https from 'https';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

export interface ITestCertificate {
	key: string;
	cert: string;
}

// a new self-signed certificate for rest.example and 127.0.0.1, its own CA
export function createTestCertificate(): ITestCertificate {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-test-cert-'));
	try {
		execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=dbFlux test',
			'-addext', 'subjectAltName=DNS:rest.example,IP:127.0.0.1', '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem')], { stdio: 'pipe' });
		return { key: fs.readFileSync(path.join(dir, 'key.pem'), 'utf8'), cert: fs.readFileSync(path.join(dir, 'cert.pem'), 'utf8') };
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

export interface ITlsServer {
	port: number;
	close(): Promise<void>;
}

async function listen(server: https.Server): Promise<ITlsServer> {
	const sockets = new Set<net.Socket>();
	server.on('connection', socket => {
		sockets.add(socket);
		socket.on('close', () => sockets.delete(socket));
	});
	server.on('tlsClientError', () => undefined);
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
	return {
		port: (server.address() as net.AddressInfo).port,
		close: () => new Promise<void>(resolve => {
			server.close(() => resolve());
			sockets.forEach(socket => socket.destroy());
		}),
	};
}

// a https:// server that answers every request with "over TLS"
export function startTlsServer(certificate: ITestCertificate): Promise<ITlsServer> {
	return listen(https.createServer(certificate, (_req, res) => res.end('over TLS')));
}

// a proxy that connects every CONNECT to one port on 127.0.0.1, itself reached over https://
export function startTlsProxy(certificate: ITestCertificate, targetPort: number): Promise<ITlsServer> {
	const server = https.createServer(certificate);
	server.on('connect', (_req, client) => {
		const target = net.connect(targetPort, '127.0.0.1', () => {
			client.write('HTTP/1.1 200 Connection established\r\n\r\n');
			client.pipe(target).pipe(client);
		});
		target.on('error', () => client.destroy());
		client.on('error', () => target.destroy());
		client.on('close', () => target.destroy());
	});
	return listen(server);
}
