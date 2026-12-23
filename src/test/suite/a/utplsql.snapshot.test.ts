import * as assert from 'assert';
import * as path from 'path';
import { ExtensionContext } from 'vscode';

import { getDBUserFromPath, getProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { TestTaskProvider } from '../../../provider/TestTaskProvider';
import { TestMode, testRequest } from '../../../stores/TaskRunRequest';
import { TestTaskStore } from '../../../stores/TestTaskStore';
import { assertEnvironmentSnapshot } from '../../helpers/environmentSnapshot';
import { levelAValues } from '../../helpers/fixtureProjects';
import { dbFlowUtplsqlFlex, dbFlowUtplsqlMulti, dbFlowUtplsqlSingle, dbFluxUtplsqlMulti, testPackagePath, utplsqlProjects } from '../../helpers/utplsqlFixtures';
import { clearTestWorkspace, fakeContext, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A of the utPLSQL cells (TestTaskProvider -> test.sh): the environment of each command per
// project mode. Level B replays the snapshots (b/utplsql.replay.test.ts).
// The commands fill TestTaskStore after their quick picks and the CLI check; the tests fill it the same way.

function resetTestTaskStore(): void {
	const store = TestTaskStore.getInstance();
	store.selectedSchemas = undefined;
	store.fileName = undefined;
	store.selectedMethod = undefined;
	store.targetPackage = undefined;
}

type Project = { appFolder: string, folders: string[] };

suite('Level A: utPLSQL environment snapshots', () => {
	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		resetTestTaskStore();
	});

	teardown(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
		resetTestTaskStore();
	});

	async function testTask(mode: TestMode, context: ExtensionContext) {
		testRequest.submit({ mode });
		const tasks = await new TestTaskProvider(context).provideTasks() ?? [];
		assert.strictEqual(tasks.length, 1);
		assert.strictEqual(tasks[0].name, mode);
		return tasks[0];
	}

	// Execute utPLSQL tests: the schemas picked in the quick pick (all of them here)
	async function executeTests(project: Project, context: ExtensionContext = fakeContext()) {
		TestTaskStore.getInstance().selectedSchemas = project.folders.map(folder => `db/${folder}`);
		return testTask('executeTests', context);
	}

	// Execute utPLSQL test with current Package / code coverage: the schema of the test package
	async function executePackage(mode: TestMode, project: Project, options: { method?: string, target?: string } = {}) {
		const root = testWorkspaceRoot();
		const context = fakeContext();
		const fileName = path.posix.join(root.split(path.sep).join(path.posix.sep), testPackagePath(project.appFolder));
		const store = TestTaskStore.getInstance();
		store.selectedSchemas = [`db/${getDBUserFromPath(fileName, await getProjectInfos(context))}`];
		store.fileName = fileName;
		store.selectedMethod = options.method ?? '';
		store.targetPackage = options.target;
		return testTask(mode, context);
	}

	const sqlnetValues = (root: string) => ({ WORKSPACE: root, TNS: levelAValues.tns, APP_PWD: levelAValues.appPwd });

	// Execute utPLSQL tests

	test('executeTests: dbFlow SINGLE connects as DB_APP_USER', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlSingle());
		const task = await executeTests(utplsqlProjects.single);

		assertEnvironmentSnapshot('executeTests.SQLNET.SINGLE', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlow project, SINGLE, the app schema folder picked' });
	});

	test('executeTests: dbFlow MULTI connects to every picked schema through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlMulti());
		const task = await executeTests(utplsqlProjects.multi);

		assertEnvironmentSnapshot('executeTests.SQLNET.MULTI', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlow project, MULTI, data/logic/app picked' });
	});

	test('executeTests: dbFlow FLEX connects to the folder schemas through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlFlex());
		const task = await executeTests(utplsqlProjects.flex);

		assertEnvironmentSnapshot('executeTests.SQLNET.FLEX', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlow project, FLEX, both schema folders picked' });
	});

	test('executeTests: dbFlux MULTI connects directly to a schema with its own secret', async () => {
		const root = testWorkspaceRoot();
		const project = dbFluxUtplsqlMulti(root);
		writeProjectFiles(root, project.files);
		const task = await executeTests(utplsqlProjects.multi, fakeContext(project.workspaceState, project.secrets));

		assertEnvironmentSnapshot('executeTests.SQLNET.dbFlux-MULTI', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlux project, MULTI, data schema with its own secret, data/logic/app picked' });
	});

	// Execute utPLSQL test with current Package

	test('executeTestPackage: dbFlow SINGLE runs the current test package', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlSingle());
		const task = await executePackage('executeTestPackage', utplsqlProjects.single);

		assertEnvironmentSnapshot('executeTestPackage.SQLNET.SINGLE', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL test with current Package / SQLNET', description: 'dbFlow project, SINGLE, test package spec', file: testPackagePath(utplsqlProjects.single.appFolder) });
	});

	test('executeTestPackage: dbFlow MULTI runs the selected test method through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlMulti());
		const task = await executePackage('executeTestPackage', utplsqlProjects.multi, { method: 'run_runs' });

		assertEnvironmentSnapshot('executeTestPackage.SQLNET.MULTI', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL test with current Package / SQLNET', description: 'dbFlow project, MULTI, test method run_runs selected in the app schema', file: testPackagePath(utplsqlProjects.multi.appFolder) });
	});

	test('executeTestPackage: dbFlow FLEX runs the current test package through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlFlex());
		const task = await executePackage('executeTestPackage', utplsqlProjects.flex);

		assertEnvironmentSnapshot('executeTestPackage.SQLNET.FLEX', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL test with current Package / SQLNET', description: 'dbFlow project, FLEX, test package spec in 02_demo_flex_app', file: testPackagePath(utplsqlProjects.flex.appFolder) });
	});

	// Execute utPLSQL code coverage for current Package

	test('executeTestPackageWithCodeCoverage: dbFlow SINGLE covers the picked packages', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlSingle());
		const task = await executePackage('executeTestPackageWithCodeCoverage', utplsqlProjects.single, { target: 'demo_pkg|demo_broken_pkg' });

		assertEnvironmentSnapshot('executeTestPackageWithCodeCoverage.SQLNET.SINGLE', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL code coverage for current Package / SQLNET', description: 'dbFlow project, SINGLE, coverage of demo_pkg and demo_broken_pkg', file: testPackagePath(utplsqlProjects.single.appFolder) });
	});

	test('executeTestPackageWithCodeCoverage: dbFlow MULTI covers through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlMulti());
		const task = await executePackage('executeTestPackageWithCodeCoverage', utplsqlProjects.multi, { target: 'demo_pkg' });

		assertEnvironmentSnapshot('executeTestPackageWithCodeCoverage.SQLNET.MULTI', task, sqlnetValues(root),
			{ cell: 'Execute utPLSQL code coverage for current Package / SQLNET', description: 'dbFlow project, MULTI, coverage of demo_pkg in the app schema', file: testPackagePath(utplsqlProjects.multi.appFolder) });
	});
});
