import * as assert from 'assert';
import * as fs from 'fs';
import { ExtensionContext, Task } from 'vscode';

import { CompileSchemasProvider } from '../../../provider/CompileSchemasProvider';
import { CompileTaskProvider } from '../../../provider/CompileTaskProvider';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { compileFileRequest, compileSchemasRequest } from '../../../stores/TaskRunRequest';
import { withEnvironment } from '../../helpers/environment';
import { assertEnvironmentSnapshot, toSnapshot } from '../../helpers/environmentSnapshot';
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
	name: string;     // snapshot name prefix
	title: string;
	file?: string;    // active file or picked folder
	opensFile?: boolean;
	submit: () => void;
	provider: (context: ExtensionContext) => { provideTasks(): Thenable<Task[]> | undefined };
}

const project = exportProjects.SINGLE;   // REST is always SINGLE

const restCells: IRestCell[] = [
	{ name: 'compileFile', title: 'Compile current File', file: packageSpecPath, opensFile: true,
		submit: () => compileFileRequest.submit({ onlyTrigger: false }), provider: c => new CompileTaskProvider(c) },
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

suite('Level A: REST environment snapshots', () => {
	let environment: ReturnType<typeof withEnvironment>;

	const reset = async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	};

	setup(async () => {
		environment = withEnvironment({ REST_CLIENT_TOKEN: undefined, REST_OAUTH_BASIC_B64: undefined, REST_ALLOW_HTTP: undefined });
		await reset();
	});

	teardown(async () => {
		environment.dispose();
		await reset();
	});

	// the task of the cell as snapshot, in the project the files and the context make
	async function capture(cell: IRestCell, files: Record<string, string>, context = fakeContext()): Promise<Task> {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, { ...project.files, ...files });
		if (cell.opensFile) {
			await openInEditor(root, cell.file!);
		}
		cell.submit();
		const tasks = await cell.provider(context).provideTasks() ?? [];
		assert.strictEqual(tasks.length, 1);
		return tasks[0];
	}

	const values = (cell: IRestCell) => ({
		...levelARestPlaceholders(testWorkspaceRoot()),
		...(exportCells.some(c => c.name === cell.name) ? { APP_ID: project.appId } : {}),
	});
	const envOf = (cell: IRestCell, task: Task) => toSnapshot(task, values(cell), { cell: cell.title });

	for (const cell of restCells) {
		test(`${cell.title}: a dbFlow REST project`, async () => {
			const task = await capture(cell, dbFlowRest());

			assertEnvironmentSnapshot(`${cell.name}.REST`, task, values(cell), {
				cell: `${cell.title} / REST`,
				description: cell.name === 'compileFile' ? 'dbFlow project, REST (OAuth), package spec in the app schema folder' : 'dbFlow project, REST (OAuth)',
				...(cell.file ? { file: cell.file } : {}),
			});
		});

		test(`${cell.title}: token-only mode changes only the OAuth settings`, async () => {
			const oauth = envOf(cell, await capture(cell, dbFlowRest()));
			await reset();

			const files = dbFlowRest();
			// a left over Basic credential must not reach the script
			const applyEnv = files['apply.env'].replace(/^REST_OAUTH_TOKEN_URL=.*\n/m, '') + 'REST_USES_OAUTH=FALSE\n';
			const tokenOnly = envOf(cell, await capture(cell, { ...files, 'apply.env': applyEnv }));

			assert.strictEqual(tokenOnly.script, oauth.script);
			assert.deepStrictEqual(tokenOnly.env, { ...oauth.env, ...tokenOnlyEnv });
		});

		test(`${cell.title}: a dbFlux project builds the environment of its dbFlow twin`, async () => {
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
