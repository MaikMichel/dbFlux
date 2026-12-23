import * as vscode from 'vscode';

// Stubs for the VS Code UI the wizards (MultiStepInput: createQuickPick, createInputBox) and tree views
// (createTreeView) use. Level A drives them like a user would: pick an item, type a value, select tree items.

export interface IQuickInputStubs {
	// the label to pick from the items a quick pick shows; undefined hides it (cancel)
	pick?: (items: readonly vscode.QuickPickItem[]) => string | undefined;
	// the value to type into an input box; undefined hides it (cancel)
	input?: (prompt: string | undefined) => string | undefined;
}

export interface IQuickInputRun {
	// the items of every quick pick that was shown
	quickPicks: vscode.QuickPickItem[][];
	inputBoxes: (string | undefined)[];
}

function emitter<T>() {
	const listeners: ((e: T) => unknown)[] = [];
	const event = (listener: (e: T) => unknown) => {
		listeners.push(listener);
		return { dispose: () => listeners.splice(listeners.indexOf(listener), 1) };
	};
	return { event, fire: (e: T) => [...listeners].forEach(l => l(e)) };
}

export function stubQuickInputs(stubs: IQuickInputStubs): { run: IQuickInputRun, restore: () => void } {
	const window = vscode.window as any;
	const originals = { createQuickPick: window.createQuickPick, createInputBox: window.createInputBox };
	const run: IQuickInputRun = { quickPicks: [], inputBoxes: [] };

	window.createQuickPick = () => {
		const accept = emitter<void>(), selection = emitter<vscode.QuickPickItem[]>(), hide = emitter<void>(), button = emitter<vscode.QuickInputButton>();
		const pick: any = {
			items: [], activeItems: [], selectedItems: [], buttons: [],
			onDidAccept: accept.event, onDidChangeSelection: selection.event, onDidHide: hide.event, onDidTriggerButton: button.event,
			show: () => setTimeout(() => {
				run.quickPicks.push([...pick.items]);
				const label = stubs.pick ? stubs.pick(pick.items) : pick.items[0]?.label;
				const item = pick.items.find((i: vscode.QuickPickItem) => i.label === label);
				if (!item) {
					hide.fire();
					return;
				}
				pick.selectedItems = [item];
				if (pick.canSelectMany) {
					accept.fire();
				} else {
					selection.fire([item]);
				}
			}),
			hide: () => hide.fire(),
			dispose: () => undefined,
		};
		return pick;
	};

	window.createInputBox = () => {
		const accept = emitter<void>(), change = emitter<string>(), hide = emitter<void>(), button = emitter<vscode.QuickInputButton>();
		const box: any = {
			value: '', buttons: [],
			onDidAccept: accept.event, onDidChangeValue: change.event, onDidHide: hide.event, onDidTriggerButton: button.event,
			show: () => setTimeout(() => {
				run.inputBoxes.push(box.prompt);
				const value = stubs.input ? stubs.input(box.prompt) : box.value;
				if (value === undefined) {
					hide.fire();
					return;
				}
				box.value = value;
				accept.fire();
			}),
			hide: () => hide.fire(),
			dispose: () => undefined,
		};
		return box;
	};

	return {
		run,
		restore: () => {
			window.createQuickPick = originals.createQuickPick;
			window.createInputBox = originals.createInputBox;
		},
	};
}

export interface IStubbedTreeView<T> {
	provider: () => vscode.TreeDataProvider<T>;
	// what the user selected in the view
	select: (items: T[]) => void;
	restore: () => void;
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
		restore: () => { window.createTreeView = original; },
	};
}
