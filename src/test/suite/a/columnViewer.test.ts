import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { DBFluxTableDetails } from '../../../ui/DBFluxTableDetails';
import { addColumnSnippet } from '../../../wizards/AddColumnSnippet';
import { showTableDetailsWizard } from '../../../wizards/ShowTableDetailsWizards';
import { IMessages, stubMessages } from '../../helpers/commandDriver';
import { stubQuickInputs, stubTreeView } from '../../helpers/quickInputs';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// #45: the column viewer (dbStruct, DBFluxTableDetails) parses the local table files under db/<schema>/tables/.
// Add Table (x2) and Add Column-Snippet are registered in extension.ts: the tests call their handlers;
// the view registers the others itself: the tests run those commands.

type Item = vscode.TreeItem & { children: Item[] };

const viewId = 'dbflux.showTableDetails.treeview';

const tableFiles = {
	'db/demo/tables/emp.sql': 'create table emp (\n  empno    number(10) not null,\n  ename    varchar2(100 char),\n  sal      number(10, 2) default 0 not null\n);\n',
	'db/demo/tables/dept.sql': 'create table dept (\r\n  deptno   number not null,\r\n  dname    varchar2(30)\r\n);\r\n',
	'db/other/tables/loc.sql': 'create table loc (\n  locno number\n);\n',
	'db/_setup/tables/ignored.sql': 'create table ignored (\n  id number\n);\n',
	'db/demo/sources/packages/demo_pkg.pks': 'create or replace package demo_pkg is\nend;\n/\n',
};

suite('Column viewer', () => {
	let context: vscode.ExtensionContext;
	let tree: DBFluxTableDetails;
	let view: ReturnType<typeof stubTreeView<Item>>;
	let inputs: ReturnType<typeof stubQuickInputs> | undefined;
	// the view registers its own commands, so no CommandDriver: only the messages are stubbed
	let messages: IMessages;
	// the answer to the overwrite question of Add Column-Snippet
	let overwriteAnswer: string | undefined;

	function openView() {
		view = stubTreeView<Item>(viewId);
		try {
			tree = new DBFluxTableDetails(context);
		} finally {
			view.dispose();
		}
	}

	// the view is created again with the same workspaceState, like after a restart of VS Code
	function reopenView() {
		for (const sub of context.subscriptions.splice(0)) {
			sub.dispose();
		}
		openView();
	}

	async function tables(): Promise<Item[]> {
		return (await view.provider().getChildren(undefined) ?? []) as Item[];
	}

	async function shown(): Promise<string[]> {
		const lines: string[] = [];
		for (const table of await tables()) {
			lines.push(`${table.label} (${table.description})`);
			for (const column of (await view.provider().getChildren(table) ?? []) as Item[]) {
				lines.push(`  ${column.label} ${column.description}${(column.tooltip as string).includes('[Required]') ? ' required' : ''}`);
			}
		}
		return lines;
	}

	async function addTable(pick: string, guessContext = false) {
		inputs = stubQuickInputs({ quickPick: items => items.find(item => item.label === pick) });
		try {
			await showTableDetailsWizard(context, tree, guessContext);
		} finally {
			inputs.dispose();
		}
		// the items of each quick pick shown
		return inputs.run.shown.map(shown => shown.items);
	}

	async function copied(command: string): Promise<string> {
		const sentinel = 'nothing copied';
		await vscode.env.clipboard.writeText(sentinel);
		await vscode.commands.executeCommand(command);
		// the command does not wait for the clipboard
		let text = sentinel;
		const end = Date.now() + 2000;
		while (text === sentinel && Date.now() < end) {
			await new Promise(resolve => setTimeout(resolve, 20));
			text = await vscode.env.clipboard.readText();
		}
		return text;
	}

	setup(() => {
		writeProjectFiles(testWorkspaceRoot(), tableFiles);
		context = fakeContext();
		overwriteAnswer = undefined;
		messages = stubMessages(() => overwriteAnswer);
		openView();
	});

	teardown(async () => {
		inputs?.dispose();
		inputs = undefined;
		messages.dispose();
		for (const sub of context.subscriptions.splice(0)) {
			sub.dispose();
		}
		await closeAllEditors();
		clearTestWorkspace();
	});

	test('Add Table offers the table files of every schema and shows the columns of the picked one', async () => {
		const run = await addTable('demo/tables/emp.sql');

		assert.deepStrictEqual(run, [['demo/tables/dept.sql', 'demo/tables/emp.sql', 'other/tables/loc.sql']]);
		assert.deepStrictEqual(await shown(), [
			'emp (demo/tables/emp.sql)',
			'  empno number required',
			'  ename varchar2',
			'  sal number required',
		]);
	});

	test('Add Table parses a table file with CRLF line endings', async () => {
		await addTable('demo/tables/dept.sql');

		assert.deepStrictEqual(await shown(), ['dept (demo/tables/dept.sql)', '  deptno number required', '  dname varchar2']);
	});

	test('Add Table twice with the same file shows it once', async () => {
		await addTable('demo/tables/emp.sql');
		await addTable('demo/tables/emp.sql');

		assert.deepStrictEqual((await tables()).map(t => t.label), ['emp']);
	});

	test('Add Table (context) takes the table file open in the editor without asking', async () => {
		await openInEditor(testWorkspaceRoot(), 'db/demo/tables/dept.sql');

		const run = await addTable('demo/tables/emp.sql', true);

		assert.deepStrictEqual(run, []);
		assert.deepStrictEqual((await tables()).map(t => t.label), ['dept']);
	});

	test('Add Table (context) takes the table named in the selection', async () => {
		await openInEditor(testWorkspaceRoot(), 'db/demo/sources/packages/demo_pkg.pks');
		const editor = vscode.window.activeTextEditor!;
		await editor.edit(b => b.insert(new vscode.Position(1, 0), '  l_row emp%rowtype;\n'));
		editor.selection = new vscode.Selection(1, 8, 1, 11);

		const run = await addTable('demo/tables/dept.sql', true);

		assert.deepStrictEqual(run, []);
		assert.deepStrictEqual((await tables()).map(t => t.label), ['emp']);
	});

	test('Add Table (context) asks when neither the file nor the selection names a table', async () => {
		await openInEditor(testWorkspaceRoot(), 'db/demo/sources/packages/demo_pkg.pks');

		const run = await addTable('other/tables/loc.sql', true);

		assert.strictEqual(run.length, 1);
		assert.deepStrictEqual((await tables()).map(t => t.label), ['loc']);
	});

	test('Add Table cancelled adds nothing', async () => {
		// a cancelled MultiStepInput waits for shouldResume, which never resolves: the wizard never returns
		inputs = stubQuickInputs({ quickPick: () => undefined });
		void showTableDetailsWizard(context, tree, false);
		await new Promise(resolve => setTimeout(resolve, 200));

		assert.deepStrictEqual(await tables(), []);
	});

	test('added tables come back when the view is opened again', async () => {
		await addTable('demo/tables/emp.sql');
		await addTable('other/tables/loc.sql');

		reopenView();

		assert.deepStrictEqual((await tables()).map(t => t.label), ['emp', 'loc']);
	});

	test('Remove selected removes the table, also after the view is opened again', async () => {
		await addTable('demo/tables/emp.sql');
		await addTable('demo/tables/dept.sql');
		const [emp] = await tables();

		await vscode.commands.executeCommand(`${viewId}.clear_item`, emp);

		assert.deepStrictEqual((await tables()).map(t => t.label), ['dept']);
		reopenView();
		assert.deepStrictEqual((await tables()).map(t => t.label), ['dept']);
	});

	test('Remove all empties the view, also after the view is opened again', async () => {
		await addTable('demo/tables/emp.sql');
		await addTable('demo/tables/dept.sql');

		await vscode.commands.executeCommand(`${viewId}.clear_items`);

		assert.deepStrictEqual(await tables(), []);
		reopenView();
		assert.deepStrictEqual(await tables(), []);
	});

	test('Refresh parses the changed table files again', async () => {
		await addTable('demo/tables/emp.sql');
		writeProjectFiles(testWorkspaceRoot(), { 'db/demo/tables/emp.sql': 'create table emp (\n  empno number(10) not null,\n  hiredate date\n);\n' });

		await vscode.commands.executeCommand(`${viewId}.refresh_items`);

		assert.deepStrictEqual(await shown(), ['emp (demo/tables/emp.sql)', '  empno number required', '  hiredate date']);
	});

	test('Refresh removes a table whose file is gone, also when it is the first one', async () => {
		await addTable('demo/tables/dept.sql');
		await addTable('demo/tables/emp.sql');
		fs.rmSync(path.join(testWorkspaceRoot(), 'db/demo/tables/dept.sql'));

		await vscode.commands.executeCommand(`${viewId}.refresh_items`);

		assert.deepStrictEqual((await tables()).map(t => t.label), ['emp']);
		reopenView();
		assert.deepStrictEqual((await tables()).map(t => t.label), ['emp']);
	});

	suite('Copy', () => {
		test('a selected table copies its columns as table.column', async () => {
			await addTable('demo/tables/emp.sql');
			view.select(await tables());

			assert.strictEqual(await copied(`${viewId}.copy_selection_with_comma`), 'emp.empno, emp.ename, emp.sal');
			assert.strictEqual(await copied(`${viewId}.copy_selection_with_semicomma`), 'emp.empno;\nemp.ename;\nemp.sal;\n');
			assert.strictEqual(await copied(`${viewId}.copy_selection_with_colon`), 'emp.empno:emp.ename:emp.sal');
			assert.strictEqual(await copied(`${viewId}.copy_selection_with_colonequal`), 'emp.empno := \nemp.ename := \nemp.sal := \n');
		});

		test('selected columns copy their names', async () => {
			await addTable('demo/tables/emp.sql');
			const [emp] = await tables();
			view.select(emp.children.slice(1));

			assert.strictEqual(await copied(`${viewId}.copy_selection_with_comma`), 'ename, sal');
			assert.strictEqual(await copied(`${viewId}.copy_selection_with_colonequal`), 'ename := \nsal := \n');
		});

		test('two selected tables copy the columns of both', async () => {
			await addTable('demo/tables/emp.sql');
			await addTable('demo/tables/dept.sql');
			view.select(await tables());

			assert.strictEqual(await copied(`${viewId}.copy_selection_with_comma`), 'emp.empno, emp.ename, emp.sal, dept.deptno, dept.dname');
		});
	});

	suite('Drag into the editor with a column snippet', () => {
		// what VS Code hands to the drop provider: the dragged items as JSON
		async function dropped(items: Item[]): Promise<string> {
			writeProjectFiles(testWorkspaceRoot(), { '.vscode/dbflux.code-snippets': JSON.stringify({ assign: { scope: 'dbflux.column_context', body: ['l_§{dbflux_table}.§{dbflux_column} := §{DBFLUX_TABLE}.§{DBFLUX_COLUMN};'] } }) });
			await openInEditor(testWorkspaceRoot(), 'db/demo/sources/packages/demo_pkg.pks');
			const data = new vscode.DataTransfer();
			data.set('text/uri-list', new vscode.DataTransferItem(JSON.stringify(items)));
			inputs = stubQuickInputs({ quickPick: snippets => snippets.find(item => item.label === 'assign') });
			const edit = await tree.provideDocumentDropEdits(vscode.window.activeTextEditor!.document, new vscode.Position(1, 0), data);
			return (edit!.insertText as vscode.SnippetString).value;
		}

		test('a whole table fills in its own name for each column', async () => {
			await addTable('demo/tables/dept.sql');

			assert.strictEqual(await dropped(await tables()), 'l_dept.deptno := DEPT.DEPTNO;\nl_dept.dname := DEPT.DNAME;');
		});

		test('selected columns fill in the name of their table', async () => {
			await addTable('demo/tables/dept.sql');
			const [dept] = await tables();

			assert.strictEqual(await dropped(dept.children.slice(1)), 'l_dept.dname := DEPT.DNAME;');
		});
	});

	suite('Add Column-Snippet', () => {
		const snippetFile = () => path.join(testWorkspaceRoot(), '.vscode', 'dbflux.code-snippets');
		const readSnippets = () => JSON.parse(fs.readFileSync(snippetFile(), 'utf8'));

		async function addSnippet(name: string) {
			inputs = stubQuickInputs({ inputBox: () => name });
			try {
				await addColumnSnippet();
			} finally {
				inputs.dispose();
			}
		}

		test('the selection becomes a column snippet in .vscode/dbflux.code-snippets', async () => {
			writeProjectFiles(testWorkspaceRoot(), { 'db/demo/sources/packages/out.sql': "line one\ndbms_output.put_line('§{DBFLUX_COLUMN}');\nline three\n" });
			await openInEditor(testWorkspaceRoot(), 'db/demo/sources/packages/out.sql');
			vscode.window.activeTextEditor!.selection = new vscode.Selection(1, 0, 2, 10);

			await addSnippet('my_output');

			const snippet = readSnippets().my_output;
			assert.strictEqual(snippet.scope, 'dbflux.column_context');
			assert.deepStrictEqual(snippet.body, ["dbms_output.put_line('§{DBFLUX_COLUMN}');", 'line three']);
			// only the placeholders with braces are replaced
			assert.deepStrictEqual(snippet.description.match(/§[^\s,.']+/g), ['§{DBFLUX_COLUMN}', '§{dbflux_column}', '§{DBFLUX_TABLE}', '§{dbflux_table}']);
			assert.deepStrictEqual(messages.infos, ['ObjectType "my_output" Snippet added to snippet file: .vscode/dbflux.code-snippets']);
		});

		test('without a selection it takes the shipped column snippet and keeps the snippets already there', async () => {
			writeProjectFiles(testWorkspaceRoot(), { '.vscode/dbflux.code-snippets': JSON.stringify({ existing: { scope: 'dbflux.column_context', body: ['x'] } }) });
			await openInEditor(testWorkspaceRoot(), 'db/demo/tables/emp.sql');

			await addSnippet('from_default');

			const snippets = readSnippets();
			assert.deepStrictEqual(snippets.existing.body, ['x']);
			assert.match(snippets.from_default.body.join('\n'), /§\{DBFLUX_TABLE\}.*§\{DBFLUX_COLUMN\}/);
		});

		test('cancelled, it writes no snippet', async () => {
			await openInEditor(testWorkspaceRoot(), 'db/demo/tables/emp.sql');

			// a cancelled MultiStepInput never returns (see Add Table cancelled)
			inputs = stubQuickInputs({ inputBox: () => undefined });
			void addColumnSnippet();
			await new Promise(resolve => setTimeout(resolve, 200));

			assert.strictEqual(fs.existsSync(snippetFile()), false);
		});

		test('an existing snippet stays when the user does not confirm the overwrite', async () => {
			writeProjectFiles(testWorkspaceRoot(), { '.vscode/dbflux.code-snippets': JSON.stringify({ mine: { scope: 'dbflux.column_context', body: ['old'] } }) });
			await openInEditor(testWorkspaceRoot(), 'db/demo/tables/emp.sql');
			vscode.window.activeTextEditor!.selection = new vscode.Selection(0, 0, 0, 6);
			overwriteAnswer = 'No';
			await addSnippet('mine');

			assert.deepStrictEqual(messages.warnings, ['Existing ObjectType: "mine" found, process to overwrite?']);
			assert.deepStrictEqual(readSnippets().mine.body, ['old']);
		});
	});
});
