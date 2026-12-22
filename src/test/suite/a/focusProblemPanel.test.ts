import * as assert from 'assert';
import * as vscode from 'vscode';

import { ConfigurationManager, focusProblemPanel } from '../../../helper/ConfigurationManager';
import { packageSpecPath } from '../../helpers/fixtureProjects';
import { clearTestWorkspace, closeAllEditors, openInEditor, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Issue #54: the diagnostics listener of focusProblemPanel is disposed when it fires and when it times out.
// A disposed listener no longer focuses the problem panel, so the tests count the focus commands.
suite('Level A: focusProblemPanel', () => {
	const originals: Record<string, any> = {};
	let diagnostics: vscode.DiagnosticCollection;
	let focused: number;

	const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

	setup(async () => {
		clearTestWorkspace();
		writeProjectFiles(testWorkspaceRoot(), { [packageSpecPath]: 'create or replace package demo_pkg is end;\n' });
		await openInEditor(testWorkspaceRoot(), packageSpecPath);
		diagnostics = vscode.languages.createDiagnosticCollection('dbflux-test');
		focused = 0;

		originals.getFocusProblemPanelWhenExists = ConfigurationManager.getFocusProblemPanelWhenExists;
		originals.executeCommand = vscode.commands.executeCommand;
		(ConfigurationManager as any).getFocusProblemPanelWhenExists = () => true;
		(vscode.commands as any).executeCommand = async (id: string, ...args: any[]) => {
			if (id === 'workbench.action.problems.focus') {
				focused++;
				return undefined;
			}
			return originals.executeCommand(id, ...args);
		};
	});

	teardown(async () => {
		// no listener of these tests may outlive them
		focusProblemPanel();
		(ConfigurationManager as any).getFocusProblemPanelWhenExists = originals.getFocusProblemPanelWhenExists;
		(vscode.commands as any).executeCommand = originals.executeCommand;
		diagnostics.dispose();
		await closeAllEditors();
		clearTestWorkspace();
	});

	// a compile error reported for a file, as the problem matcher would
	async function reportError(uri: vscode.Uri, message: string) {
		diagnostics.set(uri, [new vscode.Diagnostic(new vscode.Range(0, 0, 0, 1), message)]);
		await sleep(50);
	}

	function activeUri(): vscode.Uri {
		return vscode.window.activeTextEditor!.document.uri;
	}

	test('an error in the active file focuses the problem panel, once', async () => {
		focusProblemPanel(1000);
		await reportError(activeUri(), 'PLS-00103: first');
		assert.strictEqual(focused, 1);

		// the listener is gone after it fired
		await reportError(activeUri(), 'PLS-00103: second');
		assert.strictEqual(focused, 1);
	});

	test('an error in another file keeps waiting for the active file', async () => {
		focusProblemPanel(1000);
		await reportError(vscode.Uri.file('/somewhere/else.sql'), 'PLS-00103');
		assert.strictEqual(focused, 0);
		await reportError(activeUri(), 'PLS-00103');
		assert.strictEqual(focused, 1);
	});

	test('after the timeout an error no longer focuses the problem panel', async () => {
		focusProblemPanel(30);
		await sleep(100);
		await reportError(activeUri(), 'PLS-00103');
		assert.strictEqual(focused, 0);
	});

	test('the next compile replaces the listener still waiting from the previous one', async () => {
		focusProblemPanel(1000);
		focusProblemPanel(1000);
		await reportError(activeUri(), 'PLS-00103');
		assert.strictEqual(focused, 1);
	});
});
