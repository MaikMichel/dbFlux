import * as http from 'http';
import * as net from 'net';

// A forward proxy that sends every http:// request to one target server, whatever host the client asked for:
// a request only reaches the target through the proxy. It answers CONNECT (https:// targets) with 403,
// with `tunnel` it connects it to the target.

export interface IFakeProxy {
	url: string;
	// "GET http://host/path" and "CONNECT host:port", in order
	requests: string[];
	// the Proxy-Authorization of each request
	authorizations: (string | undefined)[];
	close(): Promise<void>;
}

export async function startFakeProxy(targetBaseUrl: string, options: { tunnel?: boolean } = {}): Promise<IFakeProxy> {
	const requests: string[] = [];
	const authorizations: (string | undefined)[] = [];
	const target = new URL(targetBaseUrl);

	const server = http.createServer((req, res) => {
		requests.push(`${req.method} ${req.url}`);
		authorizations.push(req.headers['proxy-authorization']);
		const { pathname } = new URL(req.url!);
		const forwarded = http.request({ host: target.hostname, port: target.port, method: req.method, path: pathname, headers: req.headers }, answer => {
			res.writeHead(answer.statusCode!, answer.headers);
			answer.pipe(res);
		});
		req.pipe(forwarded);
	});
	const tunnels = new Set<net.Socket>();   // server.close waits for them
	server.on('connect', (req, socket) => {
		requests.push(`CONNECT ${req.url}`);
		authorizations.push(req.headers['proxy-authorization']);
		if (options.tunnel) {
			const tunnel = net.connect(Number(target.port), target.hostname, () => {
				socket.write('HTTP/1.1 200 Connection established\r\n\r\n');
				socket.pipe(tunnel).pipe(socket);
			});
			tunnels.add(tunnel);
			tunnel.on('error', () => socket.destroy());
			tunnel.on('close', () => { tunnels.delete(tunnel); socket.destroy(); });
			socket.on('error', () => tunnel.destroy());
			socket.on('close', () => tunnel.destroy());
			return;
		}
		socket.end('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: 16\r\nConnection: close\r\n\r\nblocked by proxy');
	});

	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
	return {
		url: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`,
		requests,
		authorizations,
		close: () => new Promise<void>(resolve => {
			server.close(() => resolve());
			tunnels.forEach(tunnel => tunnel.destroy());
		}),
	};
}
