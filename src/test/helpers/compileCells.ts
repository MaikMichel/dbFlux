import * as vscode from 'vscode';

import { getProjectInfos } from '../../provider/AbstractBashTaskProvider';
import { registerCompileFileCommand } from '../../provider/CompileTaskProvider';
import { CommandDriver, ICommandRun, ICommandStubs } from './commandDriver';
import { dbFlowEnvFiles, dbFlowSqlnetSingle, dbFluxSecrets, fixtureProjects, levelAValues, packageSpecPath, packageSpecSource } from './fixtureProjects';
import { fakeContext } from './testProject';

// The files of the cells Compile current File, Run trigger for current File, Compile selected Schemas
// and Run SQLcl / Run SQL+ (#43) in the fixture projects of fixtureProjects.ts.

export const appId = fixtureProjects.SINGLE.appId;

export const multiPackagePath = `db/${fixtureProjects.MULTI.appSchemaFolder}/sources/packages/demo_pkg.pks`;
export const flexPackagePath = `db/${fixtureProjects.FLEX.appSchemaFolder}/sources/packages/demo_pkg.pks`;
export const setupFilePath = 'db/_setup/users/01_create_demo.sql';
export const staticJsPath = `static/f${appId}/src/js/demo.js`;
export const staticCssPath = `static/f${appId}/src/css/demo.css`;
export const staticImagePath = `static/f${appId}/src/img/logo.svg`;
export const pluginImagePath = `plugin/f${appId}/DEMO_PLUGIN/src/demo_plugin.png`;
// FLEX: static/ and plugin/ hold <schema>/<workspace>/ above the application
const flex = fixtureProjects.FLEX;
export const flexStaticImagePath = `static/${flex.apexBase}f${flex.appId}/src/img/logo.svg`;
export const flexPluginImagePath = `plugin/${flex.apexBase}f${flex.appId}/DEMO_PLUGIN/src/demo_plugin.png`;
// an exported application and a REST module, SINGLE and FLEX
export const apexInstallPath = `apex/f${appId}/install.sql`;
export const flexApexInstallPath = `apex/${flex.apexBase}f${flex.appId}/install.sql`;
export const restModulePath = 'rest/modules/demo/demo.module.sql';
export const flexRestModulePath = `rest/${flex.restBase}modules/demo/demo.module.sql`;
// REST mode is always SINGLE: the file names its one schema
export const restReportSqlPath = 'reports/exports/demo_export.sql';
export const reportSqlPath = 'reports/exports/demo_multi_data_export.sql';

export const staticJsSource = 'function demoGreeting(name) {\n  var greeting = "Hello " + name;\n  return greeting;\n}\n';
export const staticCssSource = '.demo-region {\n  color: red;\n\n  margin: 0px;\n}\n';
export const staticImageSource = '<svg xmlns="http://www.w3.org/2000/svg"/>\n';
export const pluginImageSource = 'PNGDATA';
export const setupSource = 'create user demo identified by demo;\n';
export const reportSqlSource = 'select * from demo_data;\n';

export const restModuleSource = "begin\n  ords.define_module(p_module_name => 'demo', p_base_path => '/demo/');\nend;\n/\n";

// an application as "apex export -split" writes it: install.sql only includes its files
export function apexExportFiles(installFile: string, app: string): Record<string, string> {
	const folder = installFile.replace(/install\.sql$/, '');
	return {
		[installFile]: 'prompt --install\n@@application/set_environment.sql\n@@application/pages/page_00001.sql\n',
		[`${folder}application/set_environment.sql`]: `begin\nwwv_flow_imp.import_begin (\n p_default_id_offset=>0\n,p_default_application_id=>${app}\n);\nend;\n/\n`,
		[`${folder}application/pages/page_00001.sql`]: "prompt page 1, ^VERSION\n",
	};
}

const keep = (folder: string) => ({ [`${folder}/.gitkeep`]: '' });

// dbFlow SINGLE with an admin password, a static application and a plugin
export function dbFlowSqlnetSingleFull(): Record<string, string> {
	const single = dbFlowSqlnetSingle();
	return {
		...single,
		'apply.env': single['apply.env'] + `DB_ADMIN_PWD=${levelAValues.adminPwd}\n`,
		[setupFilePath]: setupSource,
		[staticJsPath]: staticJsSource,
		[staticCssPath]: staticCssSource,
		[staticImagePath]: staticImageSource,
		[pluginImagePath]: pluginImageSource,
		...apexExportFiles(apexInstallPath, appId),
		[restModulePath]: restModuleSource,
	};
}

// dbFlow MULTI with a package in the app schema and a SQL file in reports/
export function dbFlowSqlnetMulti(): Record<string, string> {
	return {
		...dbFlowEnvFiles('MULTI'),
		...keep('db/demo_multi_data/tables'),
		...keep('db/demo_multi_logic/sources/packages'),
		[multiPackagePath]: packageSpecSource,
		[reportSqlPath]: reportSqlSource,
	};
}

// dbFlow FLEX with a package in the numbered app schema folder, a static file, a plugin file, an application and a REST module
export function dbFlowSqlnetFlex(): Record<string, string> {
	return {
		...dbFlowEnvFiles('FLEX'),
		...keep('db/01_demo_flex_data/tables'),
		[flexPackagePath]: packageSpecSource,
		[flexStaticImagePath]: staticImageSource,
		[flexPluginImagePath]: pluginImageSource,
		...apexExportFiles(flexApexInstallPath, flex.appId),
		[flexRestModulePath]: restModuleSource,
	};
}

// dbFlux SINGLE: the config lives in workspaceState and secrets, the files only hold the sources
export function dbFluxSqlnetSingle(root: string): { files: Record<string, string>, context: vscode.ExtensionContext } {
	return {
		files: { [packageSpecPath]: packageSpecSource },
		context: fakeContext(fixtureProjects.SINGLE.dbFluxState, dbFluxSecrets(root)),
	};
}

// runs Compile current File (or Run trigger for current File) on the open editor and returns its task
export async function compileFileCommandTask(context: vscode.ExtensionContext, commandKey: string = 'dbFlux.compileFile', stubs: ICommandStubs = {}): Promise<{ task: vscode.Task, run: ICommandRun }> {
	const driver = new CommandDriver(context, stubs);
	try {
		const handler = await driver.register(async ctx => registerCompileFileCommand(await getProjectInfos(ctx), ctx, commandKey));
		await handler();
		const tasks = await driver.waitForTasks();
		return { task: tasks[0], run: driver.run };
	} finally {
		driver.dispose();
	}
}
