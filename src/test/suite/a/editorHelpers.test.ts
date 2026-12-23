import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

import { registerCopySelectionWithFilenameToClipBoard, registerOpenSpecOrBody } from '../../../provider/AddFolderCommands';
import { revealItemWizard } from '../../../wizards/RevealItemWizard';
import { CommandDriver } from '../../helpers/commandDriver';
import { stubQuickInputs } from '../../helpers/quickInputs';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// #45: the editor helpers work on the local files only, in every project mode.
// Each suite has its own schema folder: VS Code may still hold a closed document of another suite with its old content.

const relative = (file: string | undefined) => file ? path.relative(testWorkspaceRoot(), file).split(path.sep).join('/') : undefined;
const activeFile = () => relative(vscode.window.activeTextEditor?.document.fileName);

suite('Open corresponding Spec or Body', () => {
	let driver: CommandDriver;
	let openSpecOrBody: () => Promise<unknown>;

	setup(async () => {
		writeProjectFiles(testWorkspaceRoot(), {
			'db/nav/sources/packages/demo_pkg.pks': 'create or replace package demo_pkg is\nend;\n/\n',
			'db/nav/sources/packages/demo_pkg.pkb': 'create or replace package body demo_pkg is\nend;\n/\n',
			'db/nav/sources/packages/BIG_PKG.PKS': 'create or replace package big_pkg is\nend;\n/\n',
			'db/nav/sources/packages/BIG_PKG.PKB': 'create or replace package body big_pkg is\nend;\n/\n',
			'db/nav/sources/packages/lonely_pkg.pks': 'create or replace package lonely_pkg is\nend;\n/\n',
			'db/nav/sources/types/demo_t.tps': 'create or replace type demo_t as object (\n  id number\n);\n/\n',
			'db/nav/sources/types/demo_t.tpb': 'create or replace type body demo_t is\nend;\n/\n',
			'db/nav/tables/emp.sql': 'create table emp (\n  empno number\n);\n',
			'db/nav/tables/tables_ddl/emp.1.sql': 'alter table emp add ename varchar2(100);\n',
			'db/nav/tables/tables_ddl/emp.3.sql': 'alter table emp add hiredate date;\n',
			'db/nav/tables/tables_ddl/emp.2.sql': 'alter table emp add sal number;\n',
			'db/nav/tables/tables_ddl/emp_hist.5.sql': 'alter table emp_hist add note varchar2(100);\n',
			'db/nav/tables/dept.sql': 'create table dept (\n  deptno number\n);\n',
		});
		driver = new CommandDriver(fakeContext());
		openSpecOrBody = await driver.register(() => registerOpenSpecOrBody());
	});

	teardown(async () => {
		driver.dispose();
		await closeAllEditors();
		clearTestWorkspace();
	});

	async function switchesTo(from: string, to: string) {
		await openInEditor(testWorkspaceRoot(), from);
		await openSpecOrBody();
		await waitUntil(() => activeFile() === to, () => `${from}: expected ${to}, active is ${activeFile()}`);
	}

	async function staysOn(from: string) {
		await openInEditor(testWorkspaceRoot(), from);
		await openSpecOrBody();
		await new Promise(resolve => setTimeout(resolve, 300));
		assert.strictEqual(activeFile(), from);
	}

	test('a package spec opens its body and back', async () => {
		await switchesTo('db/nav/sources/packages/demo_pkg.pks', 'db/nav/sources/packages/demo_pkg.pkb');
		await switchesTo('db/nav/sources/packages/demo_pkg.pkb', 'db/nav/sources/packages/demo_pkg.pks');
	});

	test('upper case extensions switch to upper case', async () => {
		await switchesTo('db/nav/sources/packages/BIG_PKG.PKS', 'db/nav/sources/packages/BIG_PKG.PKB');
		await switchesTo('db/nav/sources/packages/BIG_PKG.PKB', 'db/nav/sources/packages/BIG_PKG.PKS');
	});

	test('a type spec opens its body and back', async () => {
		await switchesTo('db/nav/sources/types/demo_t.tps', 'db/nav/sources/types/demo_t.tpb');
		await switchesTo('db/nav/sources/types/demo_t.tpb', 'db/nav/sources/types/demo_t.tps');
	});

	test('a table opens its tables_ddl file with the highest index', async () => {
		await switchesTo('db/nav/tables/emp.sql', 'db/nav/tables/tables_ddl/emp.3.sql');
	});

	test('a tables_ddl file opens its table', async () => {
		await switchesTo('db/nav/tables/tables_ddl/emp.2.sql', 'db/nav/tables/emp.sql');
	});

	test('a spec without a body and a table without tables_ddl files stay open', async () => {
		await staysOn('db/nav/sources/packages/lonely_pkg.pks');
		await staysOn('db/nav/tables/dept.sql');
	});
});

suite('Write package name.selection to ClipBoard', () => {
	const sentinel = 'nothing copied';
	let driver: CommandDriver;
	let copySelection: () => Promise<unknown>;

	setup(async () => {
		writeProjectFiles(testWorkspaceRoot(), {
			'db/clip/sources/packages/Shop_Api.pks': 'create or replace package shop_api is\n  procedure run;\nend;\n/\n',
			'db/clip/sources/types/shape_t.tpb': 'create or replace type body shape_t is\n  member function show return varchar2;\nend;\n/\n',
			'db/clip/tables/emp.sql': 'create table emp (\n  ename varchar2(100)\n);\n',
			'db/clip/sources/views/emp_v.sql': 'create or replace view emp_v as\nselect ename from emp;\n',
		});
		driver = new CommandDriver(fakeContext());
		copySelection = await driver.register(() => registerCopySelectionWithFilenameToClipBoard());
		await vscode.env.clipboard.writeText(sentinel);
	});

	teardown(async () => {
		driver.dispose();
		await closeAllEditors();
		clearTestWorkspace();
	});

	async function copyFrom(file: string, selection: vscode.Selection): Promise<string> {
		await openInEditor(testWorkspaceRoot(), file);
		vscode.window.activeTextEditor!.selection = selection;
		await copySelection();
		// the command does not wait for the clipboard
		let text = sentinel;
		const end = Date.now() + 500;
		while (text === sentinel && Date.now() < end) {
			await new Promise(resolve => setTimeout(resolve, 20));
			text = await vscode.env.clipboard.readText();
		}
		return text;
	}

	test('in a package the selection is copied with the lower case package name', async () => {
		assert.strictEqual(await copyFrom('db/clip/sources/packages/Shop_Api.pks', new vscode.Selection(1, 12, 1, 15)), 'shop_api.run');
	});

	test('in a type body the selection is copied with the type name', async () => {
		assert.strictEqual(await copyFrom('db/clip/sources/types/shape_t.tpb', new vscode.Selection(1, 18, 1, 22)), 'shape_t.show');
	});

	test('in a table file the selection is copied with the table name', async () => {
		assert.strictEqual(await copyFrom('db/clip/tables/emp.sql', new vscode.Selection(1, 2, 1, 7)), 'emp.ename');
	});

	test('an empty selection and a sql file outside tables/ copy nothing', async () => {
		assert.strictEqual(await copyFrom('db/clip/tables/emp.sql', new vscode.Selection(1, 2, 1, 2)), sentinel);
		assert.strictEqual(await copyFrom('db/clip/sources/views/emp_v.sql', new vscode.Selection(1, 7, 1, 12)), sentinel);
	});
});

suite('Goto folder', () => {
	const originalExecute = vscode.commands.executeCommand;
	let revealed: string[];
	let inputs: ReturnType<typeof stubQuickInputs>;

	setup(() => {
		writeProjectFiles(testWorkspaceRoot(), {
			'db/demo/sources/packages/demo_pkg.pks': '',
			'db/demo/tables/tables_ddl/emp.1.sql': '',
			'db/demo/dist/out.sql': '',
			'db/_setup/users/demo.sql': '',
			'db/.hooks/pre/a.sql': '',
			'static/demo/f101/src/app.js': '',
			'reports/r1/report.sql': '',
			'apex/f101/install.sql': '',
			'rest/modules/demo/demo.sql': '',
		});
		revealed = [];
		(vscode.commands as any).executeCommand = async (id: string, ...args: unknown[]) => {
			if (id === 'revealInExplorer') {
				revealed.push(relative((args[0] as vscode.Uri).fsPath)!);
				return undefined;
			}
			return originalExecute(id, ...args);
		};
	});

	teardown(() => {
		inputs.dispose();
		(vscode.commands as any).executeCommand = originalExecute;
		clearTestWorkspace();
	});

	test('offers the folders of the project and reveals the picked one in the explorer', async () => {
		inputs = stubQuickInputs({ quickPick: items => items.find(item => item.label === 'db/demo/tables') });

		await revealItemWizard();

		assert.deepStrictEqual(inputs.run.shown.map(shown => [...shown.items!].sort()), [[
			'apex/f101',
			'db/demo/sources',
			'db/demo/sources/packages',
			'db/demo/tables',
			'db/demo/tables/tables_ddl',
			'reports/r1',
			'rest/modules',
			'rest/modules/demo',
			'static/demo/f101',
			'static/demo/f101/src',
		]]);
		assert.deepStrictEqual(revealed, ['db/demo/tables']);
	});

	test('reveals nothing when the pick is cancelled', async () => {
		inputs = stubQuickInputs({ quickPick: () => undefined });

		// a cancelled MultiStepInput waits for shouldResume, which never resolves: the wizard never returns
		void revealItemWizard();
		await new Promise(resolve => setTimeout(resolve, 200));

		assert.strictEqual(inputs.run.shown.length, 1);
		assert.deepStrictEqual(revealed, []);
	});
});
