import * as vscode from 'vscode';

// Stubs window.createQuickPick and window.createInputBox, which the wizards (MultiStepInput) use
// instead of showQuickPick/showInputBox. When one is shown the stub answers it like the CommandDriver
// stubs: quickPick gets the items, inputBox the prompt and the preset value. Default: the first item
// (canPickMany: [first]), the preset value. An undefined answer hides the input, which cancels the step.

export interface IQuickInputStubs {
	quickPick?: (items: readonly vscode.QuickPickItem[], options: { title?: string, placeHolder?: string, canPickMany: boolean }) => vscode.QuickPickItem | vscode.QuickPickItem[] | undefined;
	inputBox?: (options: { title?: string, prompt?: string, value: string }) => string | undefined;
}

export interface IQuickInputRun {
	// every input shown, in order: the title and the quick pick items (labels) or the input box prompt
	shown: { title?: string, items?: string[], prompt?: string }[];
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
		run.shown.push({ title: input.title, prompt: input.prompt });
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
