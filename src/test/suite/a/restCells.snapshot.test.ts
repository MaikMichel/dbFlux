import * as assert from 'assert';
import * as fs from 'fs';
import { ExtensionContext, Task } from 'vscode';

import { CompileSchemasProvider } from '../../../provider/CompileSchemasProvider';
import { CompileTaskProvider } from '../../../provider/CompileTaskProvider';
// the module object itself, to replace its restServerReady
// eslint-disable-next-line @typescript-eslint/no-require-imports
import RestApiUtils = require('../../../helper/RestApiUtils');
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { compileFileRequest, compileSchemasRequest } from '../../../stores/TaskRunRequest';
import {
	apexExportFiles, apexInstallPath, compileFileCommandTask, pluginImagePath, pluginImageSource, reportSqlSource, restModulePath, restModuleSource,
	restReportSqlPath, staticJsPath, staticJsSource,
} from '../../helpers/compileCells';
import { withEnvironment } from '../../helpers/environment';
import { assertEnvironmentSnapshot, assertUploadSnapshot, toSnapshot } from '../../helpers/environmentSnapshot';
import { exportCells } from '../../helpers/exportCells';
import { exportProjects } from '../../helpers/exportProjects';
import { dbFlowRest, dbFluxRestSecrets, dbFluxRestState, levelARestPlaceholders, packageSpecPath, tokenOnlyEnv } from '../../helpers/fixtureProjects';
import { snapshotDir } from '../../helpers/paths';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A of the REST cells (#44): every command REST mode offers builds the environment recorded in
// test/snapshots/<cell>.REST.json. Level B replays them in OAuth and in token-only mode
// (b/restScripts.test.ts). The check before the task is a/restGate.test.ts, the refusals of the commands
// REST mode doesn't offer are a/restModeGuard.test.ts.

interface IRestCell {
	name: string;     // snapshot name: <name>.REST[.<variant>]
	variant?: string;
	what?: string;    // the file, in the description of the snapshot
	title: string;
	file?: string;    // active file or picked folder
	opensFile?: boolean;
	uploadSnapshot?: string;   // the upload SQL file the command writes, the same as in SQLNET mode
	submit?: () => void;   // without it the command itself runs: it asks for input or writes files before its task
	provider: (context: ExtensionContext) => { provideTasks(): Thenable<Task[]> | undefined };
}

const project = exportProjects.SINGLE;   // REST is always SINGLE

// the files of the compile cells; the server check before the command (a/restGate.test.ts) is switched off here
const sourceFiles = {
	...apexExportFiles(apexInstallPath, project.appId), [restModulePath]: restModuleSource, [staticJsPath]: staticJsSource,
	[pluginImagePath]: pluginImageSource, [restReportSqlPath]: reportSqlSource,
};

const restCells: IRestCell[] = [
	{ name: 'compileFile', title: 'Compile current File', what: 'package spec in the app schema folder', file: packageSpecPath, opensFile: true,
		submit: () => compileFileRequest.submit({ onlyTrigger: false }), provider: c => new CompileTaskProvider(c) },
	...[
		{ variant: 'install', what: 'install.sql of an application', file: apexInstallPath },
		{ variant: 'rest-module', what: 'REST module demo', file: restModulePath },
		{ variant: 'static-js', what: 'static JavaScript (Terserer)', file: staticJsPath, uploadSnapshot: 'compileFile.SQLNET.static-js' },
		{ variant: 'plugin-file', what: 'plugin file (SimpleUploader)', file: pluginImagePath, uploadSnapshot: 'compileFile.SQLNET.plugin-file' },
		{ variant: 'report', what: 'SQL file in reports/', file: restReportSqlPath },
	].map(cell => ({ ...cell, name: 'compileFile', title: 'Compile current File', opensFile: true, provider: (c: ExtensionContext) => new CompileTaskProvider(c) })),
	{ name: 'compileSchemas', title: 'Compile selected Schemas',
		submit: () => {
			CompileTaskStore.getInstance().selectedSchemas = ['db/demo'];
			compileSchemasRequest.submit({ compileOption: 'Invalid' });
		},
		provider: c => new CompileSchemasProvider(c) },
	...exportCells.map(cell => ({
		name: cell.name, title: cell.title, file: cell.file(project), opensFile: cell.opensFile,
		submit: () => cell.submit(project), provider: cell.provider,
	})),
];

// the database commands that need SQL*Net: REST mode refuses them, so they have no REST snapshot
const sqlnetOnly = ['executeTestPackage', 'executeTestPackageWithCodeCoverage', 'executeTests', 'runTrigger'];

suite('Level A: REST environment snapshots', function () {
	// a command run waits up to 5 s for its task (waitUntil)
	this.timeout(10000);

	let environment: ReturnType<typeof withEnvironment>;
	const { restServerReady } = RestApiUtils;

	const reset = async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	};

	setup(async () => {
		environment = withEnvironment({ REST_CLIENT_TOKEN: undefined, REST_OAUTH_BASIC_B64: undefined, REST_ALLOW_HTTP: undefined });
		(RestApiUtils as any).restServerReady = async () => true;
		await reset();
	});

	teardown(async () => {
		(RestApiUtils as any).restServerReady = restServerReady;
		environment.dispose();
		await reset();
	});

	// the task of the cell as snapshot, in the project the files and the context make
	async function capture(cell: IRestCell, files: Record<string, string>, context = fakeContext()): Promise<Task> {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, { ...project.files, ...sourceFiles, ...files });
		if (cell.opensFile) {
			await openInEditor(root, cell.file!);
		}
		if (!cell.submit) {
			const { task, run } = await compileFileCommandTask(context);
			assert.deepStrictEqual([...run.errors, ...run.warnings], []);
			return task;
		}
		cell.submit();
		const tasks = await cell.provider(context).provideTasks() ?? [];
		assert.strictEqual(tasks.length, 1);
		return tasks[0];
	}

	const values = () => ({ ...levelARestPlaceholders(testWorkspaceRoot()), APP_ID: project.appId });
	const envOf = (cell: IRestCell, task: Task) => toSnapshot(task, values(), { cell: cell.title });

	for (const cell of restCells) {
		const title = cell.title + (cell.variant ? `, ${cell.what}` : '');

		test(`${title}: a dbFlow REST project`, async () => {
			const task = await capture(cell, dbFlowRest());

			if (cell.uploadSnapshot) {
				assertUploadSnapshot(cell.uploadSnapshot, `${testWorkspaceRoot()}/${cell.file}.sql`);
			}
			assertEnvironmentSnapshot(`${cell.name}.REST${cell.variant ? `.${cell.variant}` : ''}`, task, values(), {
				cell: `${cell.title} / REST`,
				description: 'dbFlow project, REST (OAuth)' + (cell.what ? `, ${cell.what}` : ''),
				...(cell.file ? { file: cell.file } : {}),
			});
		});

		test(`${title}: token-only mode changes only the OAuth settings`, async () => {
			const oauth = envOf(cell, await capture(cell, dbFlowRest()));
			await reset();

			const files = dbFlowRest();
			// a left over Basic credential must not reach the script
			const applyEnv = files['apply.env'].replace(/^REST_OAUTH_TOKEN_URL=.*\n/m, '') + 'REST_USES_OAUTH=FALSE\n';
			const tokenOnly = envOf(cell, await capture(cell, { ...files, 'apply.env': applyEnv }));

			assert.strictEqual(tokenOnly.script, oauth.script);
			assert.deepStrictEqual(tokenOnly.env, { ...oauth.env, ...tokenOnlyEnv });
		});

		test(`${title}: a dbFlux project builds the environment of its dbFlow twin`, async () => {
			const dbFlow = envOf(cell, await capture(cell, dbFlowRest()));
			await reset();

			const dbFlux = envOf(cell, await capture(cell, {}, fakeContext(dbFluxRestState, dbFluxRestSecrets(testWorkspaceRoot()))));

			// only dbFlow projects have variables (VAR_LIST in apply.env)
			delete dbFlow.env.DBFLOW_VAR_LIST;
			assert.deepStrictEqual(dbFlux, dbFlow);
		});
	}

	test('every database command has a REST snapshot, unless REST mode refuses it', () => {
		const cells = (mode: string) => [...new Set(fs.readdirSync(snapshotDir).map(file => file.split('.')).filter(parts => parts[1] === mode).map(parts => parts[0]))].sort();
		assert.deepStrictEqual([...cells('REST'), ...sqlnetOnly].sort(), cells('SQLNET'));
	});
});
