import * as assert from 'assert';
import * as path from 'path';
import { ConfigurationTarget, ExtensionContext, workspace } from 'vscode';

import { getDBUserFromPath, getProjectInfos } from '../../../provider/AbstractBashTaskProvider';
import { TestTaskProvider } from '../../../provider/TestTaskProvider';
import { TestMode, testRequest } from '../../../stores/TaskRunRequest';
import { TestTaskStore } from '../../../stores/TestTaskStore';
import { assertEnvironmentSnapshot } from '../../helpers/environmentSnapshot';
import { fixtureProjects, IFixtureProject, levelAPlaceholders } from '../../helpers/fixtureProjects';
import { dbFlowUtplsqlProject, dbFluxUtplsqlMulti, testPackageSpecPath } from '../../helpers/utplsqlFixtures';
import { clearTestWorkspace, fakeContext, resetCompileTaskStore, resetTestTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A of the utPLSQL cells (TestTaskProvider -> test.sh): the environment of each command per
// project mode. Level B replays the snapshots (b/utplsql.replay.test.ts).
// The commands fill TestTaskStore after their quick picks and the CLI check; the tests fill it the same way.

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
	async function executeTests(project: IFixtureProject, context: ExtensionContext = fakeContext()) {
		TestTaskStore.getInstance().selectedSchemas = project.schemaFolders.map(folder => `db/${folder}`);
		return testTask('executeTests', context);
	}

	// Execute utPLSQL test with current Package / code coverage: the schema of the test package
	async function executePackage(mode: TestMode, project: IFixtureProject, options: { method?: string, target?: string } = {}) {
		const root = testWorkspaceRoot();
		const context = fakeContext();
		const fileName = path.posix.join(root.split(path.sep).join(path.posix.sep), testPackageSpecPath(project));
		const store = TestTaskStore.getInstance();
		store.selectedSchemas = [`db/${getDBUserFromPath(fileName, await getProjectInfos(context))}`];
		store.fileName = fileName;
		store.selectedMethod = options.method ?? '';
		store.targetPackage = options.target;
		return testTask(mode, context);
	}

	// dbFlux.test.Output.Format = HTML Report while fn runs
	async function withHtmlReport<T>(fn: () => Promise<T>): Promise<T> {
		const config = () => workspace.getConfiguration('dbFlux');
		await config().update('test.Output.Format', 'HTML Report', ConfigurationTarget.Global);
		try {
			return await fn();
		} finally {
			await config().update('test.Output.Format', undefined, ConfigurationTarget.Global);
		}
	}

	// Execute utPLSQL tests

	test('executeTests: the output format HTML Report', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('SINGLE'));
		const task = await withHtmlReport(() => executeTests(fixtureProjects.SINGLE));

		assertEnvironmentSnapshot('executeTests.SQLNET.html-report', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlow project, SINGLE, output format HTML Report' });
	});

	test('executeTests: dbFlow SINGLE connects as DB_APP_USER', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('SINGLE'));
		const task = await executeTests(fixtureProjects.SINGLE);

		assertEnvironmentSnapshot('executeTests.SQLNET.SINGLE', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlow project, SINGLE, the app schema folder picked' });
	});

	test('executeTests: dbFlow MULTI connects to every picked schema through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('MULTI'));
		const task = await executeTests(fixtureProjects.MULTI);

		assertEnvironmentSnapshot('executeTests.SQLNET.MULTI', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlow project, MULTI, data/logic/app picked' });
	});

	test('executeTests: dbFlow FLEX connects to the folder schemas through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('FLEX'));
		const task = await executeTests(fixtureProjects.FLEX);

		assertEnvironmentSnapshot('executeTests.SQLNET.FLEX', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlow project, FLEX, both schema folders picked' });
	});

	test('executeTests: dbFlux MULTI connects directly to a schema with its own secret', async () => {
		const root = testWorkspaceRoot();
		const project = dbFluxUtplsqlMulti(root);
		writeProjectFiles(root, project.files);
		const task = await executeTests(fixtureProjects.MULTI, fakeContext(project.workspaceState, project.secrets));

		assertEnvironmentSnapshot('executeTests.SQLNET.dbFlux-MULTI', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL tests / SQLNET', description: 'dbFlux project, MULTI, data schema with its own secret, data/logic/app picked' });
	});

	// Execute utPLSQL test with current Package

	test('executeTestPackage: the output format HTML Report', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('SINGLE'));
		const task = await withHtmlReport(() => executePackage('executeTestPackage', fixtureProjects.SINGLE));

		assertEnvironmentSnapshot('executeTestPackage.SQLNET.html-report', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL test with current Package / SQLNET', description: 'dbFlow project, SINGLE, test package spec, output format HTML Report', file: testPackageSpecPath(fixtureProjects.SINGLE) });
	});

	test('executeTestPackage: dbFlow SINGLE runs the current test package', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('SINGLE'));
		const task = await executePackage('executeTestPackage', fixtureProjects.SINGLE);

		assertEnvironmentSnapshot('executeTestPackage.SQLNET.SINGLE', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL test with current Package / SQLNET', description: 'dbFlow project, SINGLE, test package spec', file: testPackageSpecPath(fixtureProjects.SINGLE) });
	});

	test('executeTestPackage: dbFlow MULTI runs the selected test method through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('MULTI'));
		const task = await executePackage('executeTestPackage', fixtureProjects.MULTI, { method: 'run_runs' });

		assertEnvironmentSnapshot('executeTestPackage.SQLNET.MULTI', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL test with current Package / SQLNET', description: 'dbFlow project, MULTI, test method run_runs selected in the app schema', file: testPackageSpecPath(fixtureProjects.MULTI) });
	});

	test('executeTestPackage: dbFlow FLEX runs the current test package through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('FLEX'));
		const task = await executePackage('executeTestPackage', fixtureProjects.FLEX);

		assertEnvironmentSnapshot('executeTestPackage.SQLNET.FLEX', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL test with current Package / SQLNET', description: 'dbFlow project, FLEX, test package spec in 02_demo_flex_app', file: testPackageSpecPath(fixtureProjects.FLEX) });
	});

	// Execute utPLSQL code coverage for current Package

	test('executeTestPackageWithCodeCoverage: dbFlow SINGLE covers the picked packages', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('SINGLE'));
		const task = await executePackage('executeTestPackageWithCodeCoverage', fixtureProjects.SINGLE, { target: 'demo_pkg|demo_broken_pkg' });

		assertEnvironmentSnapshot('executeTestPackageWithCodeCoverage.SQLNET.SINGLE', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL code coverage for current Package / SQLNET', description: 'dbFlow project, SINGLE, coverage of demo_pkg and demo_broken_pkg', file: testPackageSpecPath(fixtureProjects.SINGLE) });
	});

	test('executeTestPackageWithCodeCoverage: dbFlow MULTI covers through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('MULTI'));
		const task = await executePackage('executeTestPackageWithCodeCoverage', fixtureProjects.MULTI, { target: 'demo_pkg' });

		assertEnvironmentSnapshot('executeTestPackageWithCodeCoverage.SQLNET.MULTI', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL code coverage for current Package / SQLNET', description: 'dbFlow project, MULTI, coverage of demo_pkg in the app schema', file: testPackageSpecPath(fixtureProjects.MULTI) });
	});

	test('executeTestPackageWithCodeCoverage: dbFlow FLEX covers through the proxy user', async () => {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, dbFlowUtplsqlProject('FLEX'));
		const task = await executePackage('executeTestPackageWithCodeCoverage', fixtureProjects.FLEX, { target: 'demo_pkg' });

		assertEnvironmentSnapshot('executeTestPackageWithCodeCoverage.SQLNET.FLEX', task, levelAPlaceholders(root),
			{ cell: 'Execute utPLSQL code coverage for current Package / SQLNET', description: 'dbFlow project, FLEX, coverage of demo_pkg in 02_demo_flex_app', file: testPackageSpecPath(fixtureProjects.FLEX) });
	});
});
