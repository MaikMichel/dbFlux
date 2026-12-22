import * as assert from 'assert';

import { CompileTaskProvider } from '../../../provider/CompileTaskProvider';
import { compileFileRequest } from '../../../stores/TaskRunRequest';
import { assertEnvironmentSnapshot } from '../../helpers/environmentSnapshot';
import { dbFlowRest, dbFlowSqlnetSingle, levelAValues, packageSpecPath } from '../../helpers/fixtureProjects';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Example cell, level A: Compile current File builds the environment recorded in the snapshot.
// Level B replays the same snapshots (b/compileFile.replay.test.ts).
suite('Level A: Compile current File environment snapshots', () => {
	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	teardown(async () => {
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	async function compileTask(files: Record<string, string>) {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, files);
		await openInEditor(root, packageSpecPath);
		compileFileRequest.submit({ onlyTrigger: false });
		const tasks = await new CompileTaskProvider(fakeContext()).provideTasks() ?? [];
		assert.strictEqual(tasks.length, 1);
		return { root, task: tasks[0] };
	}

	test('SQLNET: a package of a dbFlow SINGLE project runs deploy.sh as DB_APP_USER', async () => {
		const { root, task } = await compileTask(dbFlowSqlnetSingle());

		assertEnvironmentSnapshot('compileFile.SQLNET', task,
			{ WORKSPACE: root, TNS: levelAValues.tns, APP_PWD: levelAValues.appPwd },
			{ cell: 'Compile current File / SQLNET', description: 'dbFlow project, SINGLE, package spec in the app schema folder', file: packageSpecPath });
	});

	test('REST: a package of a dbFlow REST project runs rest_compile.sh', async () => {
		const { root, task } = await compileTask(dbFlowRest());

		assertEnvironmentSnapshot('compileFile.REST', task,
			{ WORKSPACE: root, REST_URL: levelAValues.restUrl, REST_TOKEN_URL: levelAValues.restTokenUrl, REST_BASIC_B64: levelAValues.restBasicB64 },
			{ cell: 'Compile current File / REST', description: 'dbFlow project, REST (OAuth), package spec in the app schema folder', file: packageSpecPath });
	});
});
