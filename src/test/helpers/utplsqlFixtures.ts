import { dbFlowEnvFiles, dbFluxSecrets, fixtureProjects, IFixtureProject, ProjectMode } from './fixtureProjects';

// The files of the utPLSQL cells (Execute utPLSQL tests / test with current Package / code coverage)
// in the fixture project of each mode (fixtureProjects.ts).

export const testPackageName = 'test_demo_pkg';
export const testPackageSource = 'create or replace package test_demo_pkg is\n  --%suite(dbFlux level C fixture)\n\n  --%test(demo_pkg.run runs)\n  procedure run_runs;\nend test_demo_pkg;\n/\n';

// the test package spec in the app schema folder of a project
export function testPackageSpecPath(p: IFixtureProject): string {
	return `db/${p.appSchemaFolder}/tests/packages/${testPackageName}.pks`;
}

// a file in every schema folder, so getDBSchemaFolders finds them, and the test package
function utplsqlFiles(p: IFixtureProject): Record<string, string> {
	const files: Record<string, string> = {};
	for (const folder of p.schemaFolders) {
		files[`db/${folder}/sources/packages/.gitkeep`] = '';
	}
	files[testPackageSpecPath(p)] = testPackageSource;
	return files;
}

// dbFlow project, SQLNET, of the mode
export function dbFlowUtplsqlProject(mode: ProjectMode): Record<string, string> {
	return { ...dbFlowEnvFiles(mode), ...utplsqlFiles(fixtureProjects[mode]) };
}

// dbFlux project (config in workspaceState + secrets), SQLNET, MULTI. The data schema has its own
// secret, so it connects directly as demo_multi_data with that password, the others through the proxy.
export const dbFluxSchemaPwd = 'snapshot-data-pwd';

export function dbFluxUtplsqlMulti(root: string): { files: Record<string, string>, workspaceState: Record<string, unknown>, secrets: Record<string, string> } {
	const p = fixtureProjects.MULTI;
	return {
		files: utplsqlFiles(p),
		workspaceState: { ...p.dbFluxState, dbFlux_demo_multi_data_PWD: true },
		secrets: { ...dbFluxSecrets(root), [`${root}|dbFlux_demo_multi_data_PWD`]: dbFluxSchemaPwd },
	};
}
