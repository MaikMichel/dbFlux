import { levelAValues, packageSpecSource } from './fixtureProjects';

// Projects for the export cells (Export APEX Application ... Remove Static Application File), one per
// project mode. Names are the ones the level C jobs install (test/c/jobs/sqlnet-*.env, overlay
// test/fixtures/c): change them together. Level A writes the files into the test workspace (dbFlow:
// with build.env/apply.env, dbFlux: with the workspaceState of dbFluxState), level B only the files.

export type ExportMode = 'SINGLE' | 'MULTI' | 'FLEX';
export const exportModes: ExportMode[] = ['SINGLE', 'MULTI', 'FLEX'];

export interface IExportProject {
	mode: ExportMode;
	appId: string;           // APP_ID of the level C job, a {{APP_ID}} placeholder in the snapshots
	appUser: string;         // DB_APP_USER
	connectionUser: string;  // user the export scripts connect as (proxy for MULTI/FLEX)
	appSchemaFolder: string; // db/<folder> of the app schema
	apexFolder: string;      // what "Export APEX Application" picks
	pluginFolder: string;    // what "Export APEX Plugin" / "Export Plugin Files" pick
	restModule: string;      // what "Export REST Module" picks
	packageSpec: string;     // file of "Export DB Object (current)"
	staticFile: string;      // file of "Export / Remove Static Application File (current)"
	pluginFile: string;      // file of "Export Plugin File (current)"
	buildEnv: string;
	applyEnv: string;
	dbFluxState: Record<string, unknown>;
	files: Record<string, string>;  // project files, without build.env/apply.env
}

export const pluginName = 'demo_plugin';
export const staticFileSource = 'console.log("demo");\n';

function project(mode: ExportMode, p: {
	appId: string, appUser: string, connectionUser: string, project: string, workspace: string,
	schemas: { data?: string, logic?: string, app: string }, schemaFolders: string[], appSchemaFolder: string,
	apexBase: string, restBase: string,
}): IExportProject {
	const app = `f${p.appId}`;
	const apexFolder = `apex/${p.apexBase}${app}`;
	const pluginFolder = `plugin/${p.apexBase}${app}/${pluginName}`;
	const restModule = `rest/${p.restBase}modules/demo`;
	const packageSpec = `db/${p.appSchemaFolder}/sources/packages/demo_pkg.pks`;
	const staticFile = `static/${p.apexBase}${app}/src/js/demo.js`;
	const pluginFile = `${pluginFolder}/src/js/${pluginName}.js`;

	const files: Record<string, string> = {
		[packageSpec]: packageSpecSource,
		[`${apexFolder}/install.sql`]: 'prompt install\n',
		[`${pluginFolder}/${pluginName}.sql`]: 'prompt plugin\n',
		[`${restModule}/demo.module.sql`]: 'prompt rest\n',
		[staticFile]: staticFileSource,
		[pluginFile]: staticFileSource,
	};
	for (const folder of p.schemaFolders) {
		files[`db/${folder}/.gitkeep`] = '';
	}

	const schemaLines = [
		...(p.schemas.data ? [`DATA_SCHEMA=${p.schemas.data}`] : []),
		...(p.schemas.logic ? [`LOGIC_SCHEMA=${p.schemas.logic}`] : []),
		`APP_SCHEMA=${p.schemas.app}`,
	];

	return {
		mode,
		appId: p.appId,
		appUser: p.appUser,
		connectionUser: p.connectionUser,
		appSchemaFolder: p.appSchemaFolder,
		apexFolder, pluginFolder, restModule, packageSpec, staticFile, pluginFile,
		buildEnv: [`PROJECT=${p.project}`, `PROJECT_MODE=${mode}`, ...schemaLines, `WORKSPACE=${p.workspace}`, ''].join('\n'),
		applyEnv: `DB_APP_USER=${p.appUser}\nDB_APP_PWD=${levelAValues.appPwd}\nDB_ADMIN_USER=sys\nDB_TNS=${levelAValues.tns}\n`,
		dbFluxState: {
			dbFlux_mode: 'dbFlux',
			dbFlux_PROJECT: p.project,
			dbFlux_PROJECT_MODE: mode,
			dbFlux_DB_APP_USER: p.appUser,
			dbFlux_DB_ADMIN_USER: 'sys',
			dbFlux_DB_TNS: levelAValues.tns,
			dbFlux_APP_SCHEMA: p.schemas.app,
			dbFlux_LOGIC_SCHEMA: p.schemas.logic,
			dbFlux_DATA_SCHEMA: p.schemas.data,
			dbFlux_WORKSPACE: p.workspace,
		},
		files,
	};
}

export const exportProjects: Record<ExportMode, IExportProject> = {
	SINGLE: project('SINGLE', {
		appId: '18001', appUser: 'demo', connectionUser: 'demo', project: 'demo', workspace: 'demo',
		schemas: { app: 'demo' }, schemaFolders: ['demo'], appSchemaFolder: 'demo',
		apexBase: '', restBase: '',
	}),
	MULTI: project('MULTI', {
		appId: '18002', appUser: 'demo_multi_depl', connectionUser: 'demo_multi_depl[demo_multi_app]', project: 'demo_multi', workspace: 'demo_multi',
		schemas: { data: 'demo_multi_data', logic: 'demo_multi_logic', app: 'demo_multi_app' },
		schemaFolders: ['demo_multi_data', 'demo_multi_logic', 'demo_multi_app'], appSchemaFolder: 'demo_multi_app',
		apexBase: '', restBase: '',
	}),
	// FLEX: apex/, static/, plugin/ and rest/ hold the schema folder (and the workspace) too
	FLEX: project('FLEX', {
		appId: '18003', appUser: 'demo_flex_depl', connectionUser: 'demo_flex_depl[demo_flex_app]', project: 'demo_flex', workspace: 'demo_flex_ws',
		schemas: { data: 'demo_flex_data', app: 'demo_flex_app' },
		schemaFolders: ['01_demo_flex_data', '02_demo_flex_app'], appSchemaFolder: '02_demo_flex_app',
		apexBase: '02_demo_flex_app/demo_flex_ws/', restBase: '02_demo_flex_app/',
	}),
};

// dbFlow project files of the mode, as level A writes them
export function dbFlowExportProject(mode: ExportMode): Record<string, string> {
	const p = exportProjects[mode];
	return { 'build.env': p.buildEnv, 'apply.env': p.applyEnv, ...p.files };
}
