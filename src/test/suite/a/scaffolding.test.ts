import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { getProjectInfos, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import {
	addCustomTriggerRun, registerAddCustomtriggerRunCommand, registerAddApplicationCommand, registerAddApplicationPluginCommand, registerAddHookFileCommand, registerAddReportTypeFolderCommand,
	registerAddRESTModuleCommand, registerAddSchemaCommand, registerAddStaticApplicationFolderCommand, registerAddWorkspaceCommand,
} from '../../../provider/AddFolderCommands';
import { ConfigurationManager } from '../../../helper/ConfigurationManager';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFlowEnvFiles, dbFlowRest, fixtureProjects, ProjectMode, projectModes } from '../../helpers/fixtureProjects';
import { extensionRoot } from '../../helpers/paths';
import { stubQuickInputs } from '../../helpers/quickInputs';
import { clearTestWorkspace, closeAllEditors, fakeContext, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// Level A: the scaffolding commands (Add REST Module, APEX Application/Plugin/static folder, REPORT type,
// .hook file, Workspace, Schema, Custom Trigger Run) write folders and files into the workspace.
// FLEX keeps apex/, static/, plugin/ as <schema>/<workspace>/ and rest/ as <schema>/, the others have them flat.

const exists = (relativePath: string) => fs.existsSync(path.join(testWorkspaceRoot(), relativePath));
const read = (relativePath: string) => fs.readFileSync(path.join(testWorkspaceRoot(), relativePath), 'utf8');
const template = (name: string) => fs.readFileSync(path.join(extensionRoot, 'dist', 'templates', name), 'utf8');

// the dbFlow project of the mode with its schema folders, FLEX also with its apex/static/rest schema folders and workspace
function writeProject(mode: ProjectMode, extra: Record<string, string> = {}): void {
	const p = fixtureProjects[mode];
	const files: Record<string, string> = { ...dbFlowEnvFiles(mode), ...extra };
	for (const folder of p.schemaFolders) {
		files[`db/${folder}/tables/.gitkeep`] = '';
	}
	if (mode === 'FLEX') {
		files[`apex/${p.apexBase}.gitkeep`] = '';
		files[`static/${p.apexBase}.gitkeep`] = '';
		files[`rest/${p.restBase}.gitkeep`] = '';
	}
	writeProjectFiles(testWorkspaceRoot(), files);
}

suite('Scaffolding commands', function () {
	this.timeout(10000);
	let driver: CommandDriver | undefined;
	let inputs: ReturnType<typeof stubQuickInputs> | undefined;

	setup(() => clearTestWorkspace());

	teardown(async () => {
		driver?.dispose();
		inputs?.dispose();
		driver = undefined;
		inputs = undefined;
		await closeAllEditors();
		clearTestWorkspace();
	});

	// registers the command against the project infos of the dbFlow project in the workspace and runs it
	async function runCommand(register: (projectInfos: IProjectInfos, context: vscode.ExtensionContext) => vscode.Disposable,
		answers: { inputBox?: string[], quickPick?: (items: vscode.QuickPickItem[]) => unknown } = {}): Promise<void> {
		const boxAnswers = [...answers.inputBox ?? []];
		const nextBox = () => boxAnswers.shift();
		const pick = (items: unknown) => answers.quickPick ? answers.quickPick(items as vscode.QuickPickItem[]) : (items as unknown[])[0];
		driver = new CommandDriver(fakeContext(), { inputBox: nextBox, quickPick: pick as any });
		inputs = stubQuickInputs({ inputBox: nextBox, quickPick: pick as any });
		const handler = await driver.register(async ctx => register(await getProjectInfos(ctx), ctx));
		await handler();
	}

	const flex = fixtureProjects.FLEX;

	// where the mode keeps the folders of the app schema: FLEX <schema>/<workspace>/ resp. <schema>/
	const apexBase = (mode: ProjectMode) => fixtureProjects[mode].apexBase;
	const restBase = (mode: ProjectMode) => fixtureProjects[mode].restBase;

	for (const mode of projectModes) {
		suite(mode, () => {
			test('Add APEX Application creates the application folder and its static folder', async () => {
				writeProject(mode);
				await runCommand(registerAddApplicationCommand, { inputBox: ['18001'] });

				await waitUntil(() => exists(`static/${apexBase(mode)}f18001/src/img`), () => `no static folder, warnings: ${JSON.stringify(driver!.run.warnings)}`);
				assert.ok(exists(`apex/${apexBase(mode)}f18001`));
				for (const sub of ['js', 'css']) {
					assert.ok(exists(`static/${apexBase(mode)}f18001/src/${sub}`), sub);
				}
				assert.deepStrictEqual(driver!.run.errors, []);
			});

			test('Add APEX static folder creates only the static folder of the application', async () => {
				writeProject(mode);
				await runCommand(registerAddStaticApplicationFolderCommand, { inputBox: ['18001'] });

				await waitUntil(() => exists(`static/${apexBase(mode)}f18001/src/img`), () => 'no static folder');
				assert.ok(exists(`static/${apexBase(mode)}f18001/src/js`));
				assert.ok(!exists(`apex/${apexBase(mode)}f18001`));
			});

			test('Add REST Module creates the module folder', async () => {
				writeProject(mode);
				await runCommand(registerAddRESTModuleCommand, { inputBox: ['hr_api'] });

				await waitUntil(() => exists(`rest/${restBase(mode)}modules/hr_api`), () => `no module folder, warnings: ${JSON.stringify(driver!.run.warnings)}`);
				assert.deepStrictEqual(driver!.run.infos, [`Folder: rest/${restBase(mode)}modules/hr_api created. At next export you can export the module.`]);
			});

			test('Add APEX Plugin creates the plugin folder below the picked application', async () => {
				writeProject(mode, { [`apex/${apexBase(mode)}f18001/.gitkeep`]: '' });
				await runCommand(registerAddApplicationPluginCommand, { inputBox: ['com.demo.item'] });

				const pluginFolder = `plugin/${apexBase(mode)}f18001/COM.DEMO.ITEM/src`;
				await waitUntil(() => exists(`${pluginFolder}/img`), () => 'no plugin folder');
				assert.ok(exists(`${pluginFolder}/js`));
				assert.ok(exists(`${pluginFolder}/css`));
				// no apexplugin.json yet: it offers to create one, the stub answers nothing
				assert.deepStrictEqual(driver!.run.infos, [`Folder: plugin/${apexBase(mode)}f18001/COM.DEMO.ITEM created. Have fun, developing your plugin. Create file apexplugin.json?`]);
				assert.ok(!exists('apexplugin.json'));
			});

			test('Add REPORT type creates the report folder with a template', async () => {
				writeProject(mode);
				await runCommand(() => registerAddReportTypeFolderCommand(), { inputBox: ['invoices'] });

				assert.strictEqual(read('reports/invoices/template.sql'), template('template.sql'));
				assert.deepStrictEqual(driver!.run.infos, ['Folder: "reports/invoices" created. Sample template.sql file written']);
			});

			test('Add .hook file writes a schema hook from the hook template', async () => {
				writeProject(mode);
				const hookFolder = `db/${fixtureProjects[mode].appSchemaFolder}/.hooks/post`;
				let offered: string[] = [];
				await runCommand(() => registerAddHookFileCommand(), {
					inputBox: ['010_grants.sql'],
					quickPick: items => { offered = items.map(item => item.label); return items.find(item => item.label === hookFolder); },
				});

				await waitUntil(() => exists(`${hookFolder}/010_grants.sql`), () => `no hook file, offered: ${JSON.stringify(offered)}`);
				assert.strictEqual(read(`${hookFolder}/010_grants.sql`), template('hook.tmpl.sql'));
				// only .hooks folders are offered: the global ones and the ones of each schema
				assert.ok(offered.every(folder => folder.split('/').includes('.hooks')), JSON.stringify(offered));
				for (const folder of ['.hooks/pre', '.hooks/post', 'db/.hooks/pre', 'db/.hooks/post', ...fixtureProjects[mode].schemaFolders.map(s => `db/${s}/.hooks/pre`)]) {
					assert.ok(offered.includes(folder), `${folder} not in ${JSON.stringify(offered)}`);
				}
			});
		});
	}

	for (const folder of ['.hooks/pre', 'db/.hooks/post']) {
		test(`Add .hook file writes a global hook from the global template into ${folder}`, async () => {
			writeProject('SINGLE');
			await runCommand(() => registerAddHookFileCommand(), { inputBox: ['init'], quickPick: items => items.find(item => item.label === folder) });

			await waitUntil(() => exists(`${folder}/init.sql`), () => 'no hook file');
			assert.strictEqual(read(`${folder}/init.sql`), template('globalhook.tmpl.sql'));
		});
	}

	test('Add .hook file takes a typed .SQL extension as the extension', async () => {
		writeProject('SINGLE');
		await runCommand(() => registerAddHookFileCommand(), { inputBox: ['init.SQL'], quickPick: items => items.find(item => item.label === '.hooks/pre') });

		await waitUntil(() => exists('.hooks/pre/init.sql'), () => 'no hook file');
		assert.ok(!exists('.hooks/pre/init.SQL.sql'));
	});

	test('Add .hook file leaves an existing file alone', async () => {
		writeProject('SINGLE', { '.hooks/pre/init.sql': 'mine' });
		await runCommand(() => registerAddHookFileCommand(), { inputBox: ['init'], quickPick: items => items.find(item => item.label === '.hooks/pre') });

		await waitUntil(() => driver!.run.warnings.length > 0 || read('.hooks/pre/init.sql') !== 'mine', () => 'nothing happened');
		assert.strictEqual(read('.hooks/pre/init.sql'), 'mine');
		assert.deepStrictEqual(driver!.run.warnings, ['dbFlux: init.sql already exists and was not changed']);
	});

	suite('Add Workspace and Add Schema (FLEX only)', () => {
		for (const mode of ['SINGLE', 'MULTI'] as ProjectMode[]) {
			test(`${mode}: Add Workspace and Add Schema refuse and write nothing`, async () => {
				writeProject(mode);
				await runCommand(registerAddWorkspaceCommand);
				driver!.dispose();
				inputs!.dispose();
				await runCommand(registerAddSchemaCommand);

				assert.deepStrictEqual(inputs!.run.shown, []);
				assert.ok(!exists('apex'));
				assert.ok(!exists('db/_setup'));
			});
		}

		test('FLEX: Add Workspace creates the workspace folders and its creation scripts', async () => {
			writeProject('FLEX');
			await runCommand(registerAddWorkspaceCommand, { inputBox: ['second_ws'] });

			const setup = 'db/_setup/workspaces/second_ws';
			await waitUntil(() => exists(`${setup}/create_01_user_wsadmin.sql`), () => 'no workspace scripts');
			assert.ok(exists(`apex/${flex.schemas.app}/second_ws`));
			assert.ok(exists(`static/${flex.schemas.app}/second_ws`));
			assert.ok(exists(`${setup}/create_00_workspace.sql`));
			assert.ok(read(`${setup}/create_00_workspace.sql`).includes('second_ws'));
			// apex/ holds only the app schema, so that is the one offered
			assert.deepStrictEqual(inputs!.run.shown[0].items, [flex.schemas.app]);
		});

		test('FLEX: Add Workspace below a numbered schema folder: the scripts name the schema without the number', async () => {
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('FLEX'), 'apex/02_demo_flex_app/.gitkeep': '' });
			await runCommand(registerAddWorkspaceCommand, { inputBox: ['second_ws'] });

			const setup = 'db/_setup/workspaces/second_ws';
			await waitUntil(() => exists(`${setup}/create_01_user_wsadmin.sql`), () => 'no workspace scripts');
			assert.ok(exists('apex/02_demo_flex_app/second_ws'));
			assert.ok(exists('static/02_demo_flex_app/second_ws'));
			assert.match(read(`${setup}/create_00_workspace.sql`), /p_primary_schema => upper\('demo_flex_app'\)/);
			assert.match(read(`${setup}/create_01_user_wsadmin.sql`), /p_default_schema +=> upper\('demo_flex_app'\)/);
		});

		test('FLEX: Add Workspace without an apex/ schema folder asks for a schema first', async () => {
			writeProjectFiles(testWorkspaceRoot(), { ...dbFlowEnvFiles('FLEX'), 'apex/.gitkeep': '' });
			await runCommand(registerAddWorkspaceCommand);

			assert.deepStrictEqual(driver!.run.warnings, ['dbFlux: You have to add at least one Schema inside apex-folder. Just use Command dbFlux: Add Schema']);
			assert.deepStrictEqual(inputs!.run.shown, []);
		});

		test('FLEX: Add Schema creates the schema in the picked main folders and its user script', async () => {
			writeProject('FLEX', { 'db/_setup/users/00_create_demo_flex_depl.sql': '' });
			await runCommand(registerAddSchemaCommand, {
				inputBox: ['demo_flex_logic'],
				quickPick: items => items.filter(item => ['db', 'rest'].includes(item.label)),
			});

			await waitUntil(() => exists('db/_setup/users/01_create_demo_flex_logic.sql'), () => 'no user script');
			assert.ok(exists('db/demo_flex_logic/sources/packages'));
			assert.ok(exists('db/demo_flex_logic/.hooks/pre'));
			assert.ok(exists('rest/demo_flex_logic/modules'));
			assert.ok(!exists('apex/demo_flex_logic'));
			assert.ok(!exists('static/demo_flex_logic'));
			assert.ok(read('db/_setup/users/01_create_demo_flex_logic.sql').includes('demo_flex_logic'));
			assert.deepStrictEqual([...inputs!.run.shown[0].items!].sort(), ['apex', 'db', 'rest', 'static']);
		});

		test('FLEX: Add Schema with a numbered folder name: the user script names the schema without the number', async () => {
			writeProject('FLEX', { 'db/_setup/users/00_create_demo_flex_depl.sql': '' });
			await runCommand(registerAddSchemaCommand, { inputBox: ['03_demo_flex_logic'], quickPick: items => items.filter(item => item.label === 'db') });

			const script = 'db/_setup/users/01_create_03_demo_flex_logic.sql';
			await waitUntil(() => exists(script), () => 'no user script');
			assert.ok(exists('db/03_demo_flex_logic/sources/packages'));
			assert.match(read(script), /^create user demo_flex_logic NO AUTHENTICATION/m);
			assert.doesNotMatch(read(script), /03_demo_flex_logic/);
		});
	});

	suite('Add Custom Trigger Run', () => {
		// the tables of a project live in the data schema (SINGLE: its only schema, FLEX: the first schema folder)
		const tableSchema: Record<ProjectMode, string> = { SINGLE: 'demo', MULTI: 'demo_multi_data', FLEX: '01_demo_flex_data' };

		for (const mode of projectModes) {
			test(`${mode}: adds a trigger run on the table files of ${tableSchema[mode]} to the workspace settings`, async () => {
				writeProject(mode);
				driver = new CommandDriver(fakeContext());
				await addCustomTriggerRun(fakeContext());

				const settings = JSON.parse(read('.vscode/settings.json'));
				const schema = tableSchema[mode];
				assert.deepStrictEqual(settings['dbFlux.customTriggerRuns'], [{
					triggeringExpression: `db\\/${schema}\\/(tables|tables/tables_ddl)\\/.+\\.sql`,
					runFile: `db/${schema}/.hooks/post/010_demo.tables.sql`,
					runFileParameters: ['dev', 'dev', '${fileBasename}'],
				}]);
				assert.deepStrictEqual(driver.run.errors, []);
			});
		}

		test('uses the name of the db folder from the settings, escaped in the expression', async () => {
			writeProject('SINGLE');
			const original = ConfigurationManager.getDBFolderName;
			(ConfigurationManager as any).getDBFolderName = () => 'my.db';
			try {
				driver = new CommandDriver(fakeContext());
				await addCustomTriggerRun(fakeContext());
			} finally {
				(ConfigurationManager as any).getDBFolderName = original;
			}

			const [run] = JSON.parse(read('.vscode/settings.json'))['dbFlux.customTriggerRuns'];
			assert.strictEqual(run.runFile, `my.db/${tableSchema.SINGLE}/.hooks/post/010_demo.tables.sql`);
			assert.match(`my.db/${tableSchema.SINGLE}/tables/emp.sql`, new RegExp(run.triggeringExpression));
			assert.doesNotMatch(`myxdb/${tableSchema.SINGLE}/tables/emp.sql`, new RegExp(run.triggeringExpression));
		});

		test('is refused in a REST project and writes nothing', async () => {
			writeProjectFiles(testWorkspaceRoot(), dbFlowRest());
			driver = new CommandDriver(fakeContext());
			const handler = await driver.register(registerAddCustomtriggerRunCommand);
			await handler();
			assert.deepStrictEqual(driver.run.warnings, ['dbFlux: Add Custom Trigger Run is not available in REST mode.']);
			assert.ok(!exists('.vscode/settings.json'));
		});

		test('keeps the existing settings and trigger runs', async () => {
			writeProject('MULTI', {
				'.vscode/settings.json': '{\n    // my settings\n    "editor.tabSize": 2,\n    "dbFlux.customTriggerRuns": [{ "triggeringExpression": "x", "runFile": "y" }]\n}\n',
			});
			driver = new CommandDriver(fakeContext());
			await addCustomTriggerRun(fakeContext());

			const text = read('.vscode/settings.json');
			assert.ok(text.includes('// my settings'), text);
			const settings = (await import('jsonc-parser')).parse(text);
			assert.strictEqual(settings['editor.tabSize'], 2);
			assert.deepStrictEqual(settings['dbFlux.customTriggerRuns'].map((run: { runFile: string }) => run.runFile), ['y', 'db/demo_multi_data/.hooks/post/010_demo.tables.sql']);
		});
	});
});
