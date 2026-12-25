import * as http from 'http';
import { AddressInfo } from 'net';

// The rest_compile install scripts of dbFlow for the level A tests: as files of a .dbFlow submodule
// or of the copy in db/_setup, and as answers of a local server that stands in for GitHub.

export interface IInstallScriptOptions {
	apiLevel?: number;   // default 4
	version?: string;    // default "4.0.0"
}

// the lines of a real install script the guide reads, in their surroundings
export function installScript({ apiLevel = 4, version = '4.0.0' }: IInstallScriptOptions = {}): string {
	return [
		'', '-- Auto-generated install script', 'set define off', '',
		'create or replace package body rest_compile is',
		'    -- c_version is informational: the dbFlow release that last changed',
		'    -- rest_compile. c_api_level is the contract with the clients',
		`    c_version   constant varchar2(20) := '${version}';`,
		`    c_api_level constant pls_integer  := ${apiLevel};`,
		'end;', '/', '',
	].join('\n');
}

export interface IFakeDbFlowRelease {
	// the URLs the extension asked for, before they were redirected to the local server
	requested: string[];
	dispose(): Promise<void>;
}

// Answers every download of the extension from a local HTTP server.
export async function startFakeDbFlowRelease(answer: (response: http.ServerResponse) => void): Promise<IFakeDbFlowRelease> {
	const server = http.createServer((_request, response) => answer(response));
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;

	const requested: string[] = [];
	const original = globalThis.fetch;
	globalThis.fetch = (async (url: string, options?: RequestInit) => {
		requested.push(url);
		return original(`http://127.0.0.1:${port}${new URL(url).pathname}`, options);
	}) as typeof fetch;

	return {
		requested,
		dispose: async () => {
			globalThis.fetch = original;
			server.closeAllConnections();
			await new Promise(resolve => server.close(resolve));
		},
	};
}
