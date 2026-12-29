import * as assert from 'assert';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { createObjectTypeSnippetWizard } from '../../../wizards/CreateObjectTypeSnippetWizzard';
import { createObjectWizard, createTableDDL } from '../../../wizards/CreateObjectWizard';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFlowEnvFiles, fixtureProjects, ProjectMode, projectModes } from '../../helpers/fixtureProjects';
import { extensionRoot } from '../../helpers/paths';
import { stubQuickInputs } from '../../helpers/quickInputs';
import { clearTestWorkspace, closeAllEditors, fakeContext, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// Level A: the wizards Create Object, Create TableDDL File and Create ObjectType Snippet write local files.
// Create TableDDL File puts the git diff of the table file into the new file when the workspace is a git repo.

const read = (relativePath: string) => fs.readFileSync(path.join(testWorkspaceRoot(), relativePath), 'utf8');
const exists = (relativePath: string) => fs.existsSync(path.join(testWorkspaceRoot(), relativePath));
const git = (args: string) => execSync(`git -c user.name=dbflux -c user.email=dbflux@example.com -c commit.gpgsign=false ${args}`, { cwd: testWorkspaceRoot(), stdio: 'pipe' }).toString();

suite('Object wizards', function () {
	this.timeout(10000);
	let driver: CommandDriver;
	let inputs: ReturnType<typeof stubQuickInputs> | undefined;
	// the answer to a message with items (the overwrite question)
	let messageAnswer: string | undefined;

	setup(async () => {
		clearTestWorkspace();
		await closeAllEditors();
		messageAnswer = undefined;
		driver = new CommandDriver(fakeContext(), { messageAnswer: () => messageAnswer });
	});

	teardown(async () => {
		driver.dispose();
		inputs?.dispose();
		inputs = undefined;
		await closeAllEditors();
		clearTestWorkspace();
	});

	// answers the wizard: the quick picks in order by label, the input boxes in order
	function answer(picks: string[], boxes: string[] = []): void {
		inputs = stubQuickInputs({
			quickPick: items => {
				const label = picks.shift();
				return items.find(item => item.label === label);
			},
			inputBox: () => boxes.shift(),
		});
	}

	const offered = (step: number) => inputs!.run.shown[step].items!;

	suite('Create Object', () => {
		for (const mode of projectModes) {
			const schema = `db/${fixtureProjects[mode].appSchemaFolder}`;

			test(`${mode}: a package gets an empty spec and body in ${schema}/sources/packages`, async () => {
				writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles(mode), [`${schema}/tables/.gitkeep`]: '' });
				answer([`${schema}/sources/packages`], ['demo_pkg']);
				await createObjectWizard();

				assert.strictEqual(read(`${schema}/sources/packages/demo_pkg.pks`), '');
				assert.strictEqual(read(`${schema}/sources/packages/demo_pkg.pkb`), '');
				// the known folders of each schema, tables_ddl also as tables
				for (const folder of ['tables', 'tables/tables_ddl', 'views', 'sources/types', 'dml/patch/post', '.hooks/pre']) {
					assert.ok(offered(0).includes(`${schema}/${folder}`), `${schema}/${folder}`);
				}
				assert.ok(offered(0).includes('db/.hooks/pre'));
			});
		}

		test('a type gets an empty spec and body', async () => {
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), 'db/demo/tables/.gitkeep': '' });
			answer(['db/demo/sources/types'], ['t_point']);
			await createObjectWizard();

			assert.ok(exists('db/demo/sources/types/t_point.tps'));
			assert.ok(exists('db/demo/sources/types/t_point.tpb'));
		});

		test('any other folder gets one .sql file, also when the name has the extension', async () => {
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), 'db/demo/tables/.gitkeep': '' });
			answer(['db/demo/views'], ['emp_v.sql']);
			await createObjectWizard();

			assert.deepStrictEqual(fs.readdirSync(path.join(testWorkspaceRoot(), 'db/demo/views')), ['emp_v.sql']);
		});

		test('the name of an existing package leaves its files alone and opens the spec', async () => {
			const folder = 'db/demo/sources/packages';
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), [`${folder}/emp_api.pks`]: 'spec', [`${folder}/emp_api.pkb`]: 'body' });
			answer([folder], ['emp_api']);
			await createObjectWizard();

			assert.strictEqual(read(`${folder}/emp_api.pks`), 'spec');
			assert.strictEqual(read(`${folder}/emp_api.pkb`), 'body');
			assert.deepStrictEqual(driver.run.warnings, ['dbFlux: emp_api.pks and emp_api.pkb already exist and were not changed']);
			await waitUntil(() => vscode.window.activeTextEditor?.document.fileName.endsWith('emp_api.pks') ?? false, () => 'the spec is not open');
		});

		test('a package that has only a spec gets the missing body', async () => {
			const folder = 'db/demo/sources/packages';
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), [`${folder}/emp_api.pks`]: 'spec' });
			answer([folder], ['emp_api']);
			await createObjectWizard();

			assert.strictEqual(read(`${folder}/emp_api.pks`), 'spec');
			assert.strictEqual(read(`${folder}/emp_api.pkb`), '');
			assert.deepStrictEqual(driver.run.warnings, ['dbFlux: emp_api.pks already exists and was not changed']);
		});

		test('FLEX: a static folder of an application is offered and gets a .js file', async () => {
			const js = `static/${fixtureProjects.FLEX.apexBase}f18003/src/js`;
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('FLEX'), 'db/02_demo_flex_app/tables/.gitkeep': '', [`${js}/.gitkeep`]: '' });
			answer([js], ['app']);
			await createObjectWizard();

			assert.strictEqual(read(`${js}/app.js`), '');
		});
	});

	suite('Create TableDDL File', () => {
		const table = 'db/demo/tables/emp.sql';
		const ddl = 'db/demo/tables/tables_ddl';

		function writeTables(mode: ProjectMode = 'SINGLE', extra: Record<string, string> = {}): void {
			writeProjectFiles(testWorkspaceRoot(), {
				...dbFlowEnvFiles(mode), [table]: 'create table emp (id number);\n', 'db/demo/tables/dept.sql': 'create table dept (id number);\n', ...extra,
			});
		}

		test('offers the table files of every schema and writes <table>.1.sql into tables_ddl', async () => {
			writeTables();
			answer(['demo/tables/emp.sql']);
			await createTableDDL();

			assert.deepStrictEqual([...offered(0)].sort(), ['demo/tables/dept.sql', 'demo/tables/emp.sql']);
			assert.strictEqual(read(`${ddl}/emp.1.sql`), '/** \n  alter table emp\n**/');
		});

		test('numbers the new file after the highest existing number of the same table', async () => {
			writeTables('SINGLE', {
				[`${ddl}/emp.1.sql`]: '', [`${ddl}/emp.3.sql`]: '',
				// other tables do not count: one that ends with the name, one with digits in its name
				[`${ddl}/dept_emp.7.sql`]: '', 'db/demo/tables/emp_2024.sql': '', [`${ddl}/emp_2024.1.sql`]: '',
			});
			answer(['demo/tables/emp.sql']);
			await createTableDDL();
			assert.ok(exists(`${ddl}/emp.4.sql`), JSON.stringify(fs.readdirSync(path.join(testWorkspaceRoot(), ddl))));

			inputs!.dispose();
			answer(['demo/tables/emp_2024.sql']);
			await createTableDDL();
			assert.ok(exists(`${ddl}/emp_2024.2.sql`), JSON.stringify(fs.readdirSync(path.join(testWorkspaceRoot(), ddl))));
		});

		test('in a git repo the new file holds the changed lines of the table file', async () => {
			writeTables();
			git('init -q');
			git('add -A');
			git('commit -q -m init');
			fs.writeFileSync(path.join(testWorkspaceRoot(), table), 'create table emp (id number,\n  name varchar2(100));\n');
			answer(['demo/tables/emp.sql']);
			await createTableDDL();

			assert.strictEqual(read(`${ddl}/emp.1.sql`),
				'/** \n  modified lines in emp.sql\n    -create table emp (id number);\n    +create table emp (id number,\n    +  name varchar2(100));\n**/');
		});

		test('preselects the table of the open table file', async () => {
			writeTables();
			await vscode.window.showTextDocument(vscode.Uri.file(path.join(testWorkspaceRoot(), 'db/demo/tables/dept.sql')));
			let active: string | undefined;
			inputs = stubQuickInputs({ quickPick: items => items.find(item => item.label === 'demo/tables/dept.sql') });
			const original = vscode.window.createQuickPick;
			(vscode.window as any).createQuickPick = () => {
				const input = original();
				return new Proxy(input, { set: (target: any, key, value) => { if (key === 'activeItems') { active = value[0]?.label; } target[key] = value; return true; } });
			};
			try {
				await createTableDDL();
			} finally {
				(vscode.window as any).createQuickPick = original;
			}
			assert.strictEqual(active, 'demo/tables/dept.sql');
		});
	});

	suite('Create ObjectType Snippet', () => {
		const snippetFile = '.vscode/dbflux.code-snippets';
		const shipped = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'snippets', 'snippets.json'), 'utf8'));
		const snippets = () => JSON.parse(read(snippetFile));

		test('without a selection it adds the shipped snippet of the object type to the workspace snippets', async () => {
			writeProjectFiles(testWorkspaceRoot(), dbFlowEnvFiles('SINGLE'));
			answer(['sources-packages', 'pks']);
			await createObjectTypeSnippetWizard();

			assert.deepStrictEqual(snippets(), { 'sources-packages.pks': { body: shipped['dbflux-sources-packages.pks'].body } });
			assert.deepStrictEqual(offered(1), ['pks', 'pkb', 'sql']);
			assert.deepStrictEqual(driver.run.infos, ['ObjectType "sources-packages.pks" Snippet added to snippet file: .vscode/dbflux.code-snippets']);
		});

		test('with a selection it adds the selected text and keeps the other snippets', async () => {
			writeProjectFiles(testWorkspaceRoot(), {
				...dbFlowEnvFiles('SINGLE'),
				[snippetFile]: JSON.stringify({ 'views.sql': { body: ['create view'] } }),
				'db/demo/sources/triggers/emp_biu.sql': 'header\ncreate trigger\n  before insert\nfooter',
			});
			const editor = await vscode.window.showTextDocument(vscode.Uri.file(path.join(testWorkspaceRoot(), 'db/demo/sources/triggers/emp_biu.sql')));
			editor.selection = new vscode.Selection(1, 0, 2, 15);
			answer(['sources-triggers']);
			await createObjectTypeSnippetWizard();

			assert.deepStrictEqual(snippets(), { 'views.sql': { body: ['create view'] }, 'sources-triggers.sql': { body: ['create trigger', '  before insert'] } });
		});

		test('types are offered with the extensions of their files (tps, tpb)', async () => {
			writeProjectFiles(testWorkspaceRoot(), dbFlowEnvFiles('SINGLE'));
			answer(['sources-types', 'tps']);
			await createObjectTypeSnippetWizard();

			assert.deepStrictEqual(offered(1), ['tps', 'tpb', 'sql']);
			assert.deepStrictEqual(Object.keys(snippets()), ['sources-types.tps']);
		});

		test('answering No keeps an existing snippet of the object type', async () => {
			const existing = { 'tables.sql': { body: ['my table'] } };
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('SINGLE'), [snippetFile]: JSON.stringify(existing) });
			messageAnswer = 'No';
			answer(['tables']);
			await createObjectTypeSnippetWizard();

			assert.deepStrictEqual(driver.run.warnings, ['Existing ObjectType: "tables.sql" found, process to overwrite?']);
			assert.deepStrictEqual(snippets(), existing);
		});
	});
});

