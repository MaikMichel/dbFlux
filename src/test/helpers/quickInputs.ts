import * as vscode from 'vscode';

// Stubs for the VS Code UI the wizards and views use instead of showQuickPick/showInputBox
// (CommandDriver stubs those): createQuickPick and createInputBox (MultiStepInput), createTreeView.
//
// stubQuickInputs stubs window.createQuickPick and window.createInputBox. When one is shown the stub answers it like the CommandDriver
// stubs: quickPick gets the items, inputBox the prompt and the preset value. Default: the first item
// (canPickMany: [first]), the preset value. An undefined answer hides the input, which cancels the step.

export interface IQuickInputStubs {
	quickPick?: (items: readonly vscode.QuickPickItem[], options: { title?: string, placeHolder?: string, canPickMany: boolean }) => vscode.QuickPickItem | vscode.QuickPickItem[] | undefined;
	inputBox?: (options: { title?: string, prompt?: string, value: string }) => string | undefined;
}

export interface IQuickInputRun {
	// every input shown, in order: the title and the quick pick items (labels) or the input box prompt and preset value
	shown: { title?: string, items?: string[], prompt?: string, value?: string }[];
}

function fakeInput(kind: 'pick' | 'box', onShow: (input: any) => void): any {
	const emitters = {
		accept: new vscode.EventEmitter<void>(),
		hide: new vscode.EventEmitter<void>(),
		selection: new vscode.EventEmitter<readonly vscode.QuickPickItem[]>(),
		value: new vscode.EventEmitter<string>(),
		button: new vscode.EventEmitter<vscode.QuickInputButton>(),
	};
	const input: any = {
		kind,
		items: [], activeItems: [], selectedItems: [], value: '', buttons: [],
		onDidAccept: emitters.accept.event,
		onDidHide: emitters.hide.event,
		onDidChangeSelection: emitters.selection.event,
		onDidChangeValue: emitters.value.event,
		onDidTriggerButton: emitters.button.event,
		onDidChangeActive: new vscode.EventEmitter<readonly vscode.QuickPickItem[]>().event,
		emitters,
		show: () => setTimeout(() => onShow(input), 0),
		hide: () => emitters.hide.fire(),
		dispose: () => undefined,
	};
	return input;
}

export function stubQuickInputs(stubs: IQuickInputStubs = {}): { run: IQuickInputRun, dispose: () => void } {
	const run: IQuickInputRun = { shown: [] };
	const window = vscode.window as any;
	const originals = { createQuickPick: window.createQuickPick, createInputBox: window.createInputBox };

	window.createQuickPick = () => fakeInput('pick', input => {
		run.shown.push({ title: input.title, items: input.items.map((item: vscode.QuickPickItem) => item.label) });
		const answer = stubs.quickPick
			? stubs.quickPick(input.items, { title: input.title, placeHolder: input.placeholder, canPickMany: !!input.canSelectMany })
			: (input.canSelectMany ? [input.items[0]] : input.items[0]);
		if (answer === undefined) {
			input.emitters.hide.fire();
		} else if (input.canSelectMany) {
			input.selectedItems = answer;
			input.emitters.accept.fire();
		} else {
			input.selectedItems = [answer];
			input.emitters.selection.fire([answer]);
		}
	});
	window.createInputBox = () => fakeInput('box', input => {
		run.shown.push({ title: input.title, prompt: input.prompt, value: input.value });
		const answer = stubs.inputBox ? stubs.inputBox({ title: input.title, prompt: input.prompt, value: input.value }) : input.value;
		if (answer === undefined) {
			input.emitters.hide.fire();
		} else {
			input.value = answer;
			input.emitters.accept.fire();
		}
	});

	return {
		run,
		dispose: () => {
			window.createQuickPick = originals.createQuickPick;
			window.createInputBox = originals.createInputBox;
		},
	};
}

export interface IStubbedTreeView<T> {
	provider: () => vscode.TreeDataProvider<T>;
	// what the user selected in the view
	select: (items: T[]) => void;
	dispose: () => void;
}

// the next createTreeView of viewId returns a view whose selection the test sets
export function stubTreeView<T>(viewId: string): IStubbedTreeView<T> {
	const window = vscode.window as any;
	const original = window.createTreeView;
	let provider: vscode.TreeDataProvider<T> | undefined;
	let selection: T[] = [];

	window.createTreeView = (id: string, options: vscode.TreeViewOptions<T>) => {
		if (id !== viewId) {
			return original(id, options);
		}
		provider = options.treeDataProvider;
		return {
			get selection() { return selection; },
			visible: true,
			reveal: async () => undefined,
			dispose: () => undefined,
		};
	};

	return {
		provider: () => {
			if (!provider) {
				throw new Error(`no tree view ${viewId} created`);
			}
			return provider;
		},
		select: (items: T[]) => { selection = items; },
		dispose: () => { window.createTreeView = original; },
	};
}
