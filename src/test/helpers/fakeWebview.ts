import * as vscode from 'vscode';

import { waitUntil } from './testProject';

// Webview panels for the level A tests of the config panels and the REST compile guide:
// window.createWebviewPanel returns a fake panel, so a test can read the html the extension
// rendered and send the messages the page would post (the page's script never runs).

export interface IFakeWebviewPanel {
	viewType: string;
	title: string;
	options: vscode.WebviewPanelOptions & vscode.WebviewOptions | undefined;
	// the messages the extension posted to the page
	posted: unknown[];
	reveals: number;
	html(): string;
	// waits until the extension has rendered the page
	waitForHtml(): Promise<string>;
	// a message from the page, as the script would post it; resolves when the extension has handled it
	send(message: unknown): Promise<void>;
	dispose(): void;
}

export class FakeWebviews {
	readonly panels: IFakeWebviewPanel[] = [];
	private readonly original = (vscode.window as any).createWebviewPanel;

	constructor() {
		(vscode.window as any).createWebviewPanel = (viewType: string, title: string, _column: unknown, options?: vscode.WebviewPanelOptions & vscode.WebviewOptions) => {
			const panel = createFakePanel(viewType, title, options);
			this.panels.push(panel.fake);
			return panel.vscodePanel;
		};
	}

	// the only panel the code under test created
	single(): IFakeWebviewPanel {
		if (this.panels.length !== 1) {
			throw new Error(`expected one webview panel, got ${this.panels.length}`);
		}
		return this.panels[0];
	}

	// disposes the panels (the extension forgets them: createOrShow opens a new one) and restores the window API
	dispose(): void {
		for (const panel of this.panels) {
			panel.dispose();
		}
		(vscode.window as any).createWebviewPanel = this.original;
	}
}

function createFakePanel(viewType: string, title: string, options: vscode.WebviewPanelOptions & vscode.WebviewOptions | undefined) {
	let html = '';
	let disposed = false;
	const messageListeners: ((message: unknown) => unknown)[] = [];
	const disposeListeners: (() => unknown)[] = [];

	const fake: IFakeWebviewPanel = {
		viewType,
		title,
		options,
		posted: [],
		reveals: 0,
		html: () => html,
		waitForHtml: async () => {
			await waitUntil(() => html !== '', () => `${title}: no html rendered`);
			return html;
		},
		send: async (message: unknown) => {
			await Promise.all(messageListeners.map(listener => listener(message)));
		},
		dispose: () => {
			if (!disposed) {
				disposed = true;
				disposeListeners.forEach(listener => listener());
			}
		},
	};

	const webview = {
		get html() { return html; },
		set html(value: string) { html = value; },
		options: options ?? {},
		cspSource: 'fake-webview',
		asWebviewUri: (uri: vscode.Uri) => uri,
		postMessage: async (message: unknown) => { fake.posted.push(message); return true; },
		onDidReceiveMessage: (listener: (message: unknown) => unknown) => {
			messageListeners.push(listener);
			return { dispose: () => undefined };
		},
	};

	const vscodePanel = {
		viewType,
		title,
		webview,
		options: options ?? {},
		visible: true,
		active: true,
		reveal: () => { fake.reveals++; },
		dispose: () => fake.dispose(),
		onDidDispose: (listener: () => unknown) => {
			disposeListeners.push(listener);
			return { dispose: () => undefined };
		},
		onDidChangeViewState: () => ({ dispose: () => undefined }),
	};

	return { fake, vscodePanel };
}
