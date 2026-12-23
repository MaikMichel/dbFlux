import { levelAValues } from './fixtureProjects';

// Projects for the utPLSQL cells (Execute utPLSQL tests / test with current Package / code coverage).
// The names are the ones the level C jobs install (test/c/jobs/sqlnet-*.env, overlay test/fixtures/c):
// SINGLE demo, MULTI demo_multi (proxy demo_multi_depl), FLEX 01_demo_flex_data / 02_demo_flex_app
// (proxy demo_flex_depl, workspace demo_flex_ws). Change them together.

export const testPackageName = 'test_demo_pkg';
export const testPackageSource = 'create or replace package test_demo_pkg is\n  --%suite(dbFlux level C fixture)\n\n  --%test(demo_pkg.run runs)\n  procedure run_runs;\nend test_demo_pkg;\n/\n';

// the test package spec in the app schema folder of a project
export function testPackagePath(appFolder: string): string {
	return `db/${appFolder}/tests/packages/${testPackageName}.pks`;
}

// a file in every schema folder, so getDBSchemaFolders finds them
function schemaFolders(folders: string[], appFolder: string): Record<string, string> {
	const files: Record<string, string> = {};
	for (const folder of folders) {
		files[`db/${folder}/sources/packages/.gitkeep`] = '';
	}
	files[testPackagePath(appFolder)] = testPackageSource;
	return files;
}

const applyEnv = (appUser: string) =>
	`DB_APP_USER=${appUser}\nDB_APP_PWD=${levelAValues.appPwd}\nDB_ADMIN_USER=sys\nDB_TNS=${levelAValues.tns}\n`;

export const utplsqlProjects = {
	single: { appFolder: 'demo', folders: ['demo'] },
	multi:  { appFolder: 'demo_multi_app', folders: ['demo_multi_data', 'demo_multi_logic', 'demo_multi_app'] },
	flex:   { appFolder: '02_demo_flex_app', folders: ['01_demo_flex_data', '02_demo_flex_app'] },
};

// dbFlow project, SQLNET, SINGLE: the schema folder matches DB_APP_USER
export function dbFlowUtplsqlSingle(): Record<string, string> {
	return {
		'build.env': 'PROJECT=demo\nPROJECT_MODE=SINGLE\nAPP_SCHEMA=demo\n',
		'apply.env': applyEnv('demo'),
		...schemaFolders(utplsqlProjects.single.folders, utplsqlProjects.single.appFolder),
	};
}

// dbFlow project, SQLNET, MULTI: every schema through the proxy demo_multi_depl
export function dbFlowUtplsqlMulti(): Record<string, string> {
	return {
		'build.env': 'PROJECT=demo_multi\nPROJECT_MODE=MULTI\nDATA_SCHEMA=demo_multi_data\nLOGIC_SCHEMA=demo_multi_logic\nAPP_SCHEMA=demo_multi_app\nWORKSPACE=demo_multi\n',
		'apply.env': applyEnv('demo_multi_depl'),
		...schemaFolders(utplsqlProjects.multi.folders, utplsqlProjects.multi.appFolder),
	};
}

// dbFlow project, SQLNET, FLEX: schemas are the folder names (without the numeric prefix)
export function dbFlowUtplsqlFlex(): Record<string, string> {
	return {
		'build.env': 'PROJECT=demo_flex\nPROJECT_MODE=FLEX\nWORKSPACE=demo_flex_ws\n',
		'apply.env': applyEnv('demo_flex_depl'),
		...schemaFolders(utplsqlProjects.flex.folders, utplsqlProjects.flex.appFolder),
	};
}

// dbFlux project (config in workspaceState + secrets), SQLNET, MULTI. The data schema has its own
// secret, so it connects directly as demo_multi_data with that password, the others through the proxy.
export const dbFluxSchemaPwd = 'snapshot-data-pwd';

export function dbFluxUtplsqlMulti(root: string): { files: Record<string, string>, workspaceState: Record<string, unknown>, secrets: Record<string, string> } {
	return {
		files: schemaFolders(utplsqlProjects.multi.folders, utplsqlProjects.multi.appFolder),
		workspaceState: {
			dbFlux_mode: 'dbFlux',
			dbFlux_PROJECT: 'demo_multi',
			dbFlux_PROJECT_MODE: 'MULTI',
			dbFlux_DB_APP_USER: 'demo_multi_depl',
			dbFlux_DB_ADMIN_USER: 'sys',
			dbFlux_DB_TNS: levelAValues.tns,
			dbFlux_DATA_SCHEMA: 'demo_multi_data',
			dbFlux_LOGIC_SCHEMA: 'demo_multi_logic',
			dbFlux_APP_SCHEMA: 'demo_multi_app',
			dbFlux_WORKSPACE: 'demo_multi',
			dbFlux_demo_multi_data_PWD: true,
		},
		secrets: {
			[`${root}|dbFlux_DB_APP_PWD`]: levelAValues.appPwd,
			[`${root}|dbFlux_demo_multi_data_PWD`]: dbFluxSchemaPwd,
		},
	};
}
