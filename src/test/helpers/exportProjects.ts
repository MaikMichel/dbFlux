import { dbFlowEnvFiles, fixtureProjects, IFixtureProject, packageSpecSource, ProjectMode, projectModes } from './fixtureProjects';

// The files of the export cells (Export APEX Application ... Remove Static Application File) in the
// fixture project of each mode (fixtureProjects.ts). Level A writes them into the test workspace
// (dbFlow: with build.env/apply.env, dbFlux: with the workspaceState of dbFluxState), level B only the files.

export type ExportMode = ProjectMode;
export const exportModes = projectModes;

export interface IExportProject extends IFixtureProject {
	apexFolder: string;      // what "Export APEX Application" picks
	pluginFolder: string;    // what "Export APEX Plugin" / "Export Plugin Files" pick
	restModule: string;      // what "Export REST Module" picks
	packageSpec: string;     // file of "Export DB Object (current)"
	staticFile: string;      // file of "Export / Remove Static Application File (current)"
	pluginFile: string;      // file of "Export Plugin File (current)"
	files: Record<string, string>;  // project files, without build.env/apply.env
}

// the plugin's internal name, uppercase in APEX, names its folder (as Add APEX Plugin creates it)
export const pluginName = 'DEMO_PLUGIN';
// its files, and the exported <plugin>.sql, are lowercase
export const pluginFileName = 'demo_plugin';
export const staticFileSource = 'console.log("demo");\n';

function exportProject(p: IFixtureProject): IExportProject {
	const app = `f${p.appId}`;
	const apexFolder = `apex/${p.apexBase}${app}`;
	const pluginFolder = `plugin/${p.apexBase}${app}/${pluginName}`;
	const restModule = `rest/${p.restBase}modules/demo`;
	const packageSpec = `db/${p.appSchemaFolder}/sources/packages/demo_pkg.pks`;
	const staticFile = `static/${p.apexBase}${app}/src/js/demo.js`;
	const pluginFile = `${pluginFolder}/src/js/${pluginFileName}.js`;

	const files: Record<string, string> = {
		[packageSpec]: packageSpecSource,
		[`${apexFolder}/install.sql`]: 'prompt install\n',
		[`${pluginFolder}/${pluginFileName}.sql`]: 'prompt plugin\n',
		[`${restModule}/demo.module.sql`]: 'prompt rest\n',
		[staticFile]: staticFileSource,
		[pluginFile]: staticFileSource,
	};
	for (const folder of p.schemaFolders) {
		files[`db/${folder}/.gitkeep`] = '';
	}

	return { ...p, apexFolder, pluginFolder, restModule, packageSpec, staticFile, pluginFile, files };
}

export const exportProjects: Record<ExportMode, IExportProject> = {
	SINGLE: exportProject(fixtureProjects.SINGLE),
	MULTI: exportProject(fixtureProjects.MULTI),
	FLEX: exportProject(fixtureProjects.FLEX),
};

// dbFlow project files of the mode, as level A writes them
export function dbFlowExportProject(mode: ExportMode): Record<string, string> {
	return { ...dbFlowEnvFiles(mode), ...exportProjects[mode].files };
}
