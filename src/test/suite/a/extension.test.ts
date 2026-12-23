import * as assert from 'assert';

// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
import * as vscode from 'vscode';
// import * as myExtension from '../../../extension';

suite('Extension Test Suite', () => {
	vscode.window.showInformationMessage('Start all tests.');

	test('Sample test', () => {
		assert.strictEqual(-1, [1, 2, 3].indexOf(5));
		assert.strictEqual(-1, [1, 2, 3].indexOf(0));
	});

});

// TEMPORARY, Required checks on main (#49): this test fails on purpose so the
// test PR shows that a red `levels A+B` blocks the merge. Never merge this branch.
suite('Required checks on main (#49)', () => {
	test('fails on purpose', () => {
		assert.strictEqual(1, 2, 'intentional failure for the #49 check test');
	});
});
