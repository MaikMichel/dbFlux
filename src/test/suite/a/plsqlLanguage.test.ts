import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

// dbFlux contributes the language id plsql only so its plsql snippets register;
// files stay with whatever PL/SQL extension the user has (no file extensions, no grammar).
suite('plsql language contribution', () => {
	test('the language plsql is known, so the plsql snippets register', async () => {
		const languages = await vscode.languages.getLanguages();
		assert.ok(languages.includes('plsql'), 'language plsql is unknown');
	});

	test('PL/SQL files are not taken over by the plsql language', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-plsql-'));
		try {
			for (const name of ['table.sql', 'pck.pks', 'pck.pkb', 'proc.prc', 'body.pls', 'view.plsql']) {
				const file = path.join(dir, name);
				fs.writeFileSync(file, 'begin null; end;\n/\n');
				const document = await vscode.workspace.openTextDocument(file);
				assert.notStrictEqual(document.languageId, 'plsql', name);
			}
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
