import * as assert from 'assert';
import * as vscode from 'vscode';

import { getProjectInfos, IProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { registerCompileFileCommand, registerCompileSchemasCommand } from '../../../provider/CompileTaskProvider';
import { registerExportDBObjectCommand, registerExportDBSchemaCommand } from '../../../provider/ExportDBSchemaProvider';
import { registerExportCurrentPluginFileCommand, registerExportPluginFilesCommand } from '../../../provider/ExportPluginFilesProvider';
import { registerExportCurrentStaticFileCommand, registerExportStaticFilesCommand } from '../../../provider/ExportStaticFilesProvider';
import { registerExportAPEXCommand, registerExportAPEXPluginCommand } from '../../../provider/ExportTaskProvider';
import { registerRemoveCurrentStaticFileCommand } from '../../../provider/RemoveStaticFileProvider';
import { registerExportRESTCommand } from '../../../provider/RestTaskProvider';
import { registerSetSchemaPassword } from '../../../provider/SetSchemaPassword';
import { registerExecuteTestPackageCommand, registerExecuteTestPackageCommandWithCodeCoverage, registerExecuteTestsTaskCommand } from '../../../provider/TestTaskProvider';
import { DBFluxConfigPanel } from '../../../ui/DBFluxConfigPanel';
import { CommandDriver } from '../../helpers/commandDriver';
import { exportProjects } from '../../helpers/exportProjects';
import { FakeWebviews } from '../../helpers/fakeWebview';
import { fixtureProjects, levelAValues, packageSpecPath } from '../../helpers/fixtureProjects';
import { staticJsPath } from '../../helpers/compileCells';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A (#96): a command that needs a complete configuration says what is missing instead of doing nothing.

suite('Level A: incomplete configuration', function () {
	this.timeout(10000);

	type Register = (p: IProjectInfos, context: vscode.ExtensionContext) => vscode.Disposable;
	const commands: { name: string, register: Register, file?: string, mode?: 'MULTI' }[] = [
		{ name: 'Compile current File', register: (p, c) => registerCompileFileCommand(p, c), file: packageSpecPath },
		{ name: 'Compile selected Schemas', register: registerCompileSchemasCommand },
		{ name: 'Export APEX Application', register: registerExportAPEXCommand },
		{ name: 'Export APEX Plugin', register: registerExportAPEXPluginCommand },
		{ name: 'Export REST Module', register: registerExportRESTCommand },
		{ name: 'Export Schema', register: registerExportDBSchemaCommand },
		{ name: 'Export Object', register: registerExportDBObjectCommand, file: packageSpecPath },
		{ name: 'Export Static Files', register: registerExportStaticFilesCommand },
		{ name: 'Export current Static File', register: registerExportCurrentStaticFileCommand, file: staticJsPath },
		{ name: 'Remove current Static File', register: registerRemoveCurrentStaticFileCommand, file: staticJsPath },
		{ name: 'Export Plugin Files', register: registerExportPluginFilesCommand },
		{ name: 'Export current Plugin File', register: registerExportCurrentPluginFileCommand, file: exportProjects.SINGLE.pluginFile },
		{ name: 'Execute utPLSQL tests', register: registerExecuteTestsTaskCommand },
		{ name: 'Execute utPLSQL test with current Package', register: registerExecuteTestPackageCommand, file: packageSpecPath },
		{ name: 'Execute utPLSQL code coverage', register: registerExecuteTestPackageCommandWithCodeCoverage, file: packageSpecPath },
		{ name: 'Set Schema Password', register: registerSetSchemaPassword, mode: 'MULTI' },
	];

	let driver: CommandDriver;
	let answer: string | undefined;

	async function startDriver(state: Record<string, unknown>) {
		const context = fakeContext(state);
		driver = new CommandDriver(context, {
			messageAnswer: (_message, items) => items.find(i => i === answer),
			skipCommands: ['dbFlux.showConfig'],
		});
		return context;
	}

	setup(() => { clearTestWorkspace(); answer = undefined; });
	teardown(async () => {
		driver?.dispose();
		await closeAllEditors();
		clearTestWorkspace();
	});

	for (const { name, register, file, mode } of commands) {
		test(`${name} names the missing App Schema`, async () => {
			const context = await startDriver({ ...fixtureProjects[mode ?? 'SINGLE'].dbFluxState, dbFlux_APP_SCHEMA: '' });
			const projectInfos = await getProjectInfos(context);
			if (file) {
				writeProjectFiles(testWorkspaceRoot(), { [file]: '-- x\n' });
				await openInEditor(testWorkspaceRoot(), file);
			}
			const handler = await driver.register(() => register(projectInfos, context));
			driver.run.errors.length = 0;    // what loading the configuration has shown
			await handler();

			assert.strictEqual(driver.run.errors.length, 1, driver.run.errors.join('\n'));
			assert.match(driver.run.errors[0], /Schema configuration incomplete/);
			assert.deepStrictEqual(driver.run.tasks, []);
		});
	}

	test('the message opens the configuration', async () => {
		const context = await startDriver({ ...fixtureProjects.SINGLE.dbFluxState, dbFlux_DB_TNS: '' });
		const projectInfos = await getProjectInfos(context);
		const handler = await driver.register(() => registerCompileSchemasCommand(projectInfos, context));
		driver.run.errors.length = 0;
		driver.run.commands.length = 0;
		answer = 'Open configuration';
		await handler();
		await new Promise(resolve => setTimeout(resolve, 0));

		assert.match(driver.run.errors.join('\n'), /Connection configuration incomplete/);
		assert.deepStrictEqual(driver.run.commands, ['dbFlux.showConfig']);
	});

	suite('REST project saved by the panel', () => {
		let webviews: FakeWebviews;
		setup(() => { webviews = new FakeWebviews(); });
		teardown(() => webviews.dispose());

		const saved = async (restAppSchema: string) => {
			const context = await startDriver({});
			DBFluxConfigPanel.createOrShow(context);
			const panel = webviews.single();
			await panel.waitForHtml();
			await panel.send({
				command: 'save', connMode: 'REST', projectName: 'demo', restSqlUrl: levelAValues.restUrl,
				restOauthTokenUrl: levelAValues.restTokenUrl, restWorkspace: 'DEMO', restAppSchema,
			});
			return getProjectInfos(context);
		};

		test('is complete with the REST App Schema', async () => {
			const infos = await saved('DEMO');
			assert.deepStrictEqual([infos.isValid, infos.appSchema, infos.restAppSchema], [true, 'demo', 'DEMO']);
		});

		test('is incomplete without it', async () => {
			assert.strictEqual((await saved('')).isValid, false);
		});
	});

	test('the panel marks every field as required that a command needs', async () => {
		const webviews = new FakeWebviews();
		try {
			const context = await startDriver({});
			DBFluxConfigPanel.createOrShow(context);
			const panel = webviews.single();
			await panel.waitForHtml();
			for (const id of ['appSchema', 'dataSchema', 'logicSchema', 'restAppSchema']) {
				assert.match(panel.html(), new RegExp(`<input[^>]*id="${id}"[^>]*data-required`), id);
			}
		} finally {
			webviews.dispose();
		}
	});
});
