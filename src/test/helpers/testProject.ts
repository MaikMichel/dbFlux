import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { commands, ExtensionContext, Uri, window } from 'vscode';

import { getWorkspaceRootPath } from '../../helper/utilities';
import { CompileTaskStore } from '../../stores/CompileTaskStore';
import { TestTaskStore } from '../../stores/TestTaskStore';

// Level A runs the providers inside the test host. runTest.ts opens an empty workspace folder,
// tests write a project into it (build.env/apply.env for dbFlow, files under db/, ...) and clear it again.

export function testWorkspaceRoot(): string {
	const root = getWorkspaceRootPath();
	if (!root) {
		throw new Error('no workspace folder open: run the tests with npm test, which opens the test workspace');
	}
	return root;
}

export function writeProjectFiles(root: string, files: Record<string, string>): void {
	for (const [relativePath, content] of Object.entries(files)) {
		const file = path.join(root, relativePath);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, content);
	}
}

// removes everything inside the test workspace, but keeps the folder VS Code has open
export function clearTestWorkspace(): void {
	const root = testWorkspaceRoot();
	for (const entry of fs.readdirSync(root)) {
		fs.rmSync(path.join(root, entry), { recursive: true, force: true });
	}
}

// a project outside VS Code, for levels B (scripts run with cwd = project root).
// realpath, because the REST scripts compare realpath with pwd (macOS: /var -> /private/var)
export function createScriptProject(files: Record<string, string>): string {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-b-project-')));
	writeProjectFiles(root, files);
	return root;
}

export async function openInEditor(root: string, relativePath: string): Promise<void> {
	await window.showTextDocument(Uri.file(path.join(root, relativePath)));
}

export async function closeAllEditors(): Promise<void> {
	await commands.executeCommand('workbench.action.closeAllEditors');
}

export function resetCompileTaskStore(): void {
	const store = CompileTaskStore.getInstance();
	store.appPwd = undefined;
	store.adminPwd = undefined;
	store.adminUser = undefined;
	store.selectedSchemas = undefined;
	store.targetApplicationID = undefined;
	store.targetWorkspace = undefined;
}

export function resetTestTaskStore(): void {
	const store = TestTaskStore.getInstance();
	store.selectedSchemas = undefined;
	store.fileName = undefined;
	store.selectedMethod = undefined;
	store.targetPackage = undefined;
}

// ExtensionContext with in-memory workspaceState, globalState and secrets.
// dbFlux projects keep their config there (dbFlux_mode, dbFlux_DB_APP_USER, ...); secrets are keyed "<root>|<key>".
export function fakeContext(workspaceState: Record<string, unknown> = {}, secrets: Record<string, string> = {}): ExtensionContext {
	const memento = (data: Record<string, unknown>) => ({
		get: (key: string, defaultValue?: unknown) => key in data ? data[key] : defaultValue,
		update: async (key: string, value: unknown) => { data[key] = value; },
		keys: () => Object.keys(data),
		setKeysForSync: () => undefined,
	});
	return {
		subscriptions: [],
		workspaceState: memento({ ...workspaceState }),
		globalState: memento({}),
		secrets: {
			get: async (key: string) => secrets[key],
			store: async (key: string, value: string) => { secrets[key] = value; },
			delete: async (key: string) => { delete secrets[key]; },
		},
	} as unknown as ExtensionContext;
}

// the command handlers start their task after an un-awaited CLI check: wait for the condition, polling
export async function waitUntil(condition: () => boolean, message: () => string, timeoutMs: number = 5000): Promise<void> {
	const end = Date.now() + timeoutMs;
	while (!condition() && Date.now() < end) {
		await new Promise(resolve => setTimeout(resolve, 20));
	}
	if (!condition()) {
		throw new Error(message());
	}
}
