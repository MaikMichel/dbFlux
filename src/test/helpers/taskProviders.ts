import * as vscode from 'vscode';

import { dbFlowSqlnetSingle } from './fixtureProjects';

// Issue #54: helpers for the tests of the task providers that activate registers once per type

export const providerStaticFilePath = 'static/f100/src/js/app.js';
export const providerPluginFilePath = 'plugin/f100/myplug/src/app.js';
export const providerTestPackageBodyPath = 'db/demo/tests/packages/test_demo_pkg.pkb';

// dbFlow SINGLE project with an APEX app, a static file, a plugin, a REST module and a test package
export function providerProject(): Record<string, string> {
	return {
		...dbFlowSqlnetSingle(),
		'apex/f100/install.sql': 'prompt app 100\n',
		[providerStaticFilePath]: 'console.log(1);\n',
		[providerPluginFilePath]: 'console.log(2);\n',
		'rest/modules/api/api.sql': 'prompt api\n',
		[providerTestPackageBodyPath]: 'create or replace package body test_demo_pkg is end;\n',
		'db/demo/sources/packages/demo_pkg.pkb': 'create or replace package body demo_pkg is end;\n',
	};
}

export interface IRegisteredProvider {
	type: string;
	provider: vscode.TaskProvider;
}

// replaces tasks.registerTaskProvider; returns what was registered and restores the original
export function captureTaskProviders(): { registered: IRegisteredProvider[], live: () => IRegisteredProvider[], restore: () => void } {
	const original = vscode.tasks.registerTaskProvider;
	const registered: IRegisteredProvider[] = [];
	const disposed = new Set<IRegisteredProvider>();
	(vscode.tasks as any).registerTaskProvider = (type: string, provider: vscode.TaskProvider) => {
		const entry = { type, provider };
		registered.push(entry);
		return { dispose: () => { disposed.add(entry); } };
	};
	return {
		registered,
		live: () => registered.filter(r => !disposed.has(r)),
		restore: () => { (vscode.tasks as any).registerTaskProvider = original; },
	};
}

export async function provideAll(providers: IRegisteredProvider[]): Promise<vscode.Task[]> {
	const all: vscode.Task[] = [];
	for (const { provider } of providers) {
		all.push(...((await provider.provideTasks(new vscode.CancellationTokenSource().token)) ?? []));
	}
	return all;
}

// the provider types from the ticket, one each
export const providerTypes = [
	'CompileSchemasProvider',
	'CompileTaskProvider',
	'ConvertToDBFlowProvider',
	'ExportCurrentPluginFileProvider',
	'ExportCurrentStaticFileProvider',
	'ExportDBObjectProvider',
	'ExportDBSchemaProvider',
	'ExportPluingFilesProvider',
	'ExportStaticFilesProvider',
	'ExportTaskPluginProvider',
	'ExportTaskProvider',
	'GenerateDBFlowProjectProvider',
	'RemoveStaticFileProvider',
	'RestTaskProvider',
	'TestTaskProvider',
];
