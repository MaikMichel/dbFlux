import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { DBFluxConfigPanel } from '../../../ui/DBFluxConfigPanel';
import { createProjectFolders, hasProjectStructure } from '../../../wizards/InitializeProjectWizard';

suite('Project structure', () => {
	let root: string;

	setup(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-structure-'));
	});

	teardown(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	const dirs = (...p: string[]) => fs.readdirSync(path.join(root, ...p));

	test('hasProjectStructure is false for an empty folder and true once db exists', () => {
		assert.strictEqual(hasProjectStructure(root), false);
		fs.mkdirSync(path.join(root, 'db'));
		assert.strictEqual(hasProjectStructure(root), true);
	});

	test('SingleSchema creates only the app schema', () => {
		createProjectFolders(root, { projectName: 'proj', projectType: 'SingleSchema' });
		assert.deepStrictEqual(dirs('db').sort(), ['.hooks', '_setup', 'proj']);
		assert.deepStrictEqual(dirs('db', '_setup').sort(), ['users', 'workspaces']);
		assert.ok(fs.existsSync(path.join(root, 'db', 'proj', 'tables')));
		assert.ok(fs.existsSync(path.join(root, 'rest', 'access', 'roles')));
		for (const d of ['apex', 'static', 'reports', '.hooks']) {
			assert.ok(fs.existsSync(path.join(root, d)), d);
		}
	});

	test('MultiSchema creates data, logic and app schemas', () => {
		createProjectFolders(root, { projectName: 'proj', projectType: 'MultiSchema' });
		assert.deepStrictEqual(dirs('db').sort(), ['.hooks', '_setup', 'proj_app', 'proj_data', 'proj_logic']);
	});

	test('FlexSchema creates no schema folders and a plain rest folder', () => {
		createProjectFolders(root, { projectName: 'proj', projectType: 'FlexSchema' });
		assert.deepStrictEqual(dirs('db').sort(), ['.hooks', '_setup']);
		assert.deepStrictEqual(dirs('rest'), []);
	});

	test('REST mode forces SingleSchema and uses rest-compile setup', () => {
		createProjectFolders(root, { projectName: 'proj', projectType: 'MultiSchema', restMode: true });
		assert.deepStrictEqual(dirs('db').sort(), ['.hooks', '_setup', 'proj']);
		assert.deepStrictEqual(dirs('db', '_setup'), ['rest-compile']);
	});

	test('explicit schema names override the project name and existing folders are kept', () => {
		fs.mkdirSync(path.join(root, 'db', 'myapp'), { recursive: true });
		fs.writeFileSync(path.join(root, 'db', 'myapp', 'keep.txt'), 'x');
		createProjectFolders(root, { projectName: 'proj', projectType: 'SingleSchema', appSchema: 'myapp' });
		assert.deepStrictEqual(dirs('db').sort(), ['.hooks', '_setup', 'myapp']);
		assert.ok(fs.existsSync(path.join(root, 'db', 'myapp', 'keep.txt')));
	});

	suite('Config panel', () => {
		const msg = { projectName: 'Proj', projectMode: 'MULTI', connMode: 'SQLNET', dataSchema: 'Proj_Data', logicSchema: 'proj_logic', appSchema: 'proj_app' };
		let original: any;
		let prompts: number;
		let answer: string | undefined;

		setup(() => {
			original = vscode.window.showInformationMessage;
			prompts = 0;
			answer = 'Create folders';
			(vscode.window as any).showInformationMessage = async () => { prompts++; return answer; };
		});

		teardown(() => {
			(vscode.window as any).showInformationMessage = original;
		});

		const offer = (m: any, r: string) => (DBFluxConfigPanel.prototype as any).offerProjectStructure.call({}, m, r);

		test('creates the tree when it is missing and the user confirms', async () => {
			await offer(msg, root);
			assert.strictEqual(prompts, 2); // question + success message
			assert.deepStrictEqual(dirs('db').sort(), ['.hooks', '_setup', 'proj_app', 'proj_data', 'proj_logic']);
		});

		test('does nothing when the user declines', async () => {
			answer = undefined;
			await offer(msg, root);
			assert.strictEqual(prompts, 1);
			assert.strictEqual(fs.existsSync(path.join(root, 'db')), false);
		});

		test('does not prompt or touch the tree for a pure configuration change', async () => {
			fs.mkdirSync(path.join(root, 'db'));
			await offer(msg, root);
			assert.strictEqual(prompts, 0);
			assert.deepStrictEqual(dirs('db'), []);
		});

		test('does not prompt without a project name or workspace', async () => {
			await offer({ ...msg, projectName: '' }, root);
			await offer(msg, '');
			assert.strictEqual(prompts, 0);
		});
	});
});
