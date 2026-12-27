import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { callSnippet } from '../../../wizards/CreateObjectWizard';
import { IMessages, stubMessages } from '../../helpers/commandDriver';

// Level A, #16: a new, empty file gets the snippet of its object type, whatever its language is.
// The project lies outside the test workspace, so the listener of an activated dbFlux doesn't fill the files too.
suite('Snippet of a new file', function () {
	this.timeout(15000);
	let root: string;
	let messages: IMessages;

	setup(() => {
		root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-new-file-')));
		messages = stubMessages();
	});

	teardown(async () => {
		messages.dispose();
		// the filled files are not saved
		for (let i = 0; i < 10 && vscode.window.activeTextEditor; i++) {
			await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
		}
		fs.rmSync(root, { recursive: true, force: true });
	});

	function write(file: string, text = ''): vscode.Uri {
		const target = path.join(root, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, text);
		return vscode.Uri.file(target);
	}

	// like the listener in activate: the snippet is called when the document is opened, before its editor is shown
	async function openNew(file: string): Promise<vscode.TextDocument> {
		const document = await vscode.workspace.openTextDocument(write(file));
		const called = callSnippet(root, document);
		await vscode.window.showTextDocument(document, { preview: false });
		await called;
		return document;
	}

	for (const [file, start] of [
		['db/demo/sources/packages/demo_pkg.pks', 'create or replace package demo_pkg is'],
		['db/demo/sources/packages/demo_pkg.pkb', 'create or replace package body demo_pkg is'],
		['db/demo/views/emp_v.sql', 'create or replace'],
	]) {
		test(`${file} gets the shipped snippet`, async () => {
			const document = await openNew(file);
			assert.ok(document.getText().startsWith(start), JSON.stringify(document.getText()));
			assert.notStrictEqual(document.languageId, 'plsql');
			assert.strictEqual(messages.infos.length, 1);
		});
	}

	test('the file that was active before keeps its text', async () => {
		const old = await vscode.workspace.openTextDocument(write('db/demo/tables/old.sql', '-- keep me\n'));
		await vscode.window.showTextDocument(old, { preview: false });
		const document = await openNew('db/demo/views/emp_v.sql');
		assert.strictEqual(old.getText(), '-- keep me\n');
		assert.notStrictEqual(document.getText(), '');
	});

	test('a document that is never shown stays empty, and so does the active file', async () => {
		const active = await vscode.workspace.openTextDocument(write('active.txt'));
		await vscode.window.showTextDocument(active, { preview: false });
		const document = await vscode.workspace.openTextDocument(write('db/demo/views/emp_v.sql'));
		await callSnippet(root, document, 500);
		assert.strictEqual(document.getText(), '');
		assert.strictEqual(active.getText(), '');
	});

	test('a file with text and a file without a snippet stay as they are', async () => {
		const filled = await vscode.workspace.openTextDocument(write('db/demo/views/emp_v.sql', 'select 1 from dual'));
		await vscode.window.showTextDocument(filled, { preview: false });
		await callSnippet(root, filled);
		assert.strictEqual(filled.getText(), 'select 1 from dual');
		assert.strictEqual((await openNew('db/demo/unknown/x.sql')).getText(), '');
		assert.deepStrictEqual(messages.infos, []);
	});

	test('the snippet of the user wins over the shipped one', async () => {
		write('.vscode/dbflux.code-snippets', JSON.stringify({ 'views.sql': { body: ['-- my own', '-- ${TM_FILENAME_BASE}'] } }));
		assert.strictEqual((await openNew('db/demo/views/emp_v.sql')).getText(), '-- my own\n-- emp_v');
		assert.ok((await openNew('db/demo/tables/emp.sql')).getText().startsWith('create table'), 'the shipped one for other object types');
	});

	test('a snippet file that dbFlux cannot read leaves the shipped snippet', async () => {
		write('.vscode/dbflux.code-snippets', '// a comment\n{}');
		assert.ok((await openNew('db/demo/views/emp_v.sql')).getText().startsWith('create or replace view emp_v'));
	});
});
