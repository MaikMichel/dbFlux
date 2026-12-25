import * as assert from 'assert';
import * as vscode from 'vscode';

import { CompileSchemasProvider } from '../../../provider/CompileSchemasProvider';
import { CompileTaskProvider } from '../../../provider/CompileTaskProvider';
import { CompileTaskStore } from '../../../stores/CompileTaskStore';
import { compileFileRequest, compileSchemasRequest } from '../../../stores/TaskRunRequest';
import { dbFlowRest, dbFlowSqlnetSingle, packageSpecPath } from '../../helpers/fixtureProjects';
import { clearTestWorkspace, closeAllEditors, fakeContext, openInEditor, resetCompileTaskStore, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Level A of DBFLOW_ENABLE_WARNINGS (#30): over REST a bare dbms_warning value ("Client contract", Header names),
// over SQLNET the alter session statement.
suite('Level A: compiler warning setting of a compile', function () {
	this.timeout(10000);

	const config = () => vscode.workspace.getConfiguration('dbFlux');
	const setWarnings = async (on: boolean | undefined, excludes: unknown[] | undefined) => {
		await config().update('showWarningMessages.AfterCompilation', on, vscode.ConfigurationTarget.Global);
		await config().update('showWarningMessages.AfterCompilationExcludingFollowingCodes', excludes, vscode.ConfigurationTarget.Global);
	};

	setup(() => {
		clearTestWorkspace();
		resetCompileTaskStore();
	});
	teardown(async () => {
		await setWarnings(undefined, undefined);
		await closeAllEditors();
		clearTestWorkspace();
		resetCompileTaskStore();
	});

	async function enableWarnings(files: Record<string, string>, command: 'schemas' | 'file'): Promise<string | undefined> {
		const root = testWorkspaceRoot();
		writeProjectFiles(root, files);
		await openInEditor(root, packageSpecPath);
		CompileTaskStore.getInstance().selectedSchemas = ['db/demo'];
		compileSchemasRequest.submit({ compileOption: 'Invalid' });
		compileFileRequest.submit({ onlyTrigger: false });
		const provider = command === 'schemas' ? new CompileSchemasProvider(fakeContext()) : new CompileTaskProvider(fakeContext());
		const [task] = await provider.provideTasks() ?? [];
		compileSchemasRequest.take();
		compileFileRequest.take();
		return (task.execution as vscode.ShellExecution).options?.env?.DBFLOW_ENABLE_WARNINGS;
	}

	const cases: [string, boolean, unknown[], string, string][] = [
		['excluded codes', true, ['5050', ' 6009 '], 'ENABLE:ALL,DISABLE:(5050,6009)', "ALTER SESSION SET PLSQL_WARNINGS = 'ENABLE:ALL', 'DISABLE:(5050,  6009 )';"],
		['no excluded codes', true, [], 'ENABLE:ALL', "ALTER SESSION SET PLSQL_WARNINGS = 'ENABLE:ALL', 'DISABLE:()';"],
		['warnings off', false, ['5050'], '', ''],
	];
	for (const command of ['schemas', 'file'] as const) {
		for (const [name, on, excludes, rest, sqlnet] of cases) {
			test(`${command}, ${name}: REST "${rest}"`, async () => {
				await setWarnings(on, excludes);
				assert.strictEqual(await enableWarnings(dbFlowRest(), command), rest);
			});
			test(`${command}, ${name}: SQLNET keeps its statement`, async () => {
				await setWarnings(on, excludes);
				assert.strictEqual(await enableWarnings(dbFlowSqlnetSingle(), command), sqlnet);
			});
		}
	}
});
