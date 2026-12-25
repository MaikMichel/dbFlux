import * as net from 'net';

// A SOCKS4, 4a and 5 proxy that connects every request to one target port on 127.0.0.1, whatever destination
// the client asked for, and records what the client sent.

export interface ISocksRequest {
	version: 4 | 5;
	host: string;        // the destination as sent: a name when the proxy has to resolve it, otherwise an address
	port: number;
	user?: string;
	password?: string;   // SOCKS5 only
}

export interface IFakeSocksProxy {
	address: string;     // 127.0.0.1:<port>
	requests: ISocksRequest[];
	close(): Promise<void>;
}

export async function startFakeSocksProxy(targetPort: number): Promise<IFakeSocksProxy> {
	const requests: ISocksRequest[] = [];
	const sockets = new Set<net.Socket>();
	const track = (socket: net.Socket) => {
		sockets.add(socket);
		socket.on('close', () => sockets.delete(socket));
		socket.on('error', () => socket.destroy());
	};

	const server = net.createServer(client => {
		track(client);
		const connect = (request: ISocksRequest, granted: number[]) => {
			requests.push(request);
			const target = net.connect(targetPort, '127.0.0.1', () => {
				client.write(Buffer.from(granted));
				client.pipe(target).pipe(client);
			});
			track(target);
		};
		// the client waits for each answer, so one chunk is one message
		client.once('data', (hello: Buffer) => {
			if (hello[0] === 4) {
				const [user, name] = hello.subarray(8).toString('latin1').split('\0');
				const address = [...hello.subarray(4, 8)];
				const byName = address.slice(0, 3).every(b => b === 0);    // 4a: 0.0.0.x and the name
				connect({ version: 4, host: byName ? name : address.join('.'), port: hello.readUInt16BE(2), ...(user ? { user } : {}) }, [0, 90, 0, 0, 0, 0, 0, 0]);
				return;
			}
			const withPassword = hello.subarray(2).includes(2);
			const credentials: Pick<ISocksRequest, 'user' | 'password'> = {};
			const readRequest = () => client.once('data', (data: Buffer) => {
				const port = data.readUInt16BE(data.length - 2);
				const address = data.subarray(4, -2);
				const host = data[3] === 1 ? [...address].join('.') : data[3] === 3 ? address.subarray(1).toString() : `ipv6:${address.toString('hex')}`;
				connect({ version: 5, host, port, ...credentials }, [5, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
			});
			if (withPassword) {
				client.once('data', (data: Buffer) => {
					const userEnd = 2 + data[1];
					credentials.user = data.subarray(2, userEnd).toString();
					credentials.password = data.subarray(userEnd + 1).toString();
					readRequest();
					client.write(Buffer.from([1, 0]));
				});
			} else {
				readRequest();
			}
			client.write(Buffer.from([5, withPassword ? 2 : 0]));
		});
	});

	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
	return {
		address: `127.0.0.1:${(server.address() as net.AddressInfo).port}`,
		requests,
		close: () => new Promise<void>(resolve => {
			server.close(() => resolve());
			sockets.forEach(socket => socket.destroy());
		}),
	};
}
