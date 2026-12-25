// Small projects for the example cells. Level A writes them into the test workspace,
// level B only needs the compiled file (its path comes from the snapshot).
// Level C replays the snapshots against a real DB, so schema, workspace and file names here are the
// ones its jobs install (test/c/jobs/*.env, overlay test/fixtures/c): change them together.

export const packageSpecPath = 'db/demo/sources/packages/demo_pkg.pks';
export const packageSpecSource = 'create or replace package demo_pkg is\n  procedure run;\nend demo_pkg;\n/\n';

// placeholder values level A uses; levels B and C fill in their own
export const levelAValues = {
	tns: 'snapshot-db:1521/snapshot_pdb',
	appPwd: 'snapshot-app-pwd',
	adminPwd: 'snapshot-admin-pwd',
	restUrl: 'https://snapshot-ords.example/ords/demo/dbflow/deploy',
	restTokenUrl: 'https://snapshot-ords.example/ords/demo/oauth/token',
	restBasicB64: 'c25hcHNob3Q6Y2xpZW50',
	restClientToken: 'snapshot-client-token',
};

// the placeholder values level A masks in a SQLNET snapshot (WORKSPACE is the test workspace)
export function levelAPlaceholders(root: string, extra: Record<string, string> = {}): Record<string, string> {
	return { WORKSPACE: root, TNS: levelAValues.tns, APP_PWD: levelAValues.appPwd, ADMIN_PWD: levelAValues.adminPwd, ...extra };
}

// the values level B fills in: the passwords have a space, so each must arrive as one logon argument
export const levelBValues = {
	tns: 'fake-db:1521/freepdb1',
	appPwd: 'abc defg',
	adminPwd: 'adm in',
};

// the placeholder values level B fills into a SQLNET snapshot (WORKSPACE is the script project)
export function levelBPlaceholders(project: string, extra: Record<string, string> = {}): Record<string, string> {
	return { WORKSPACE: project, TNS: levelBValues.tns, APP_PWD: levelBValues.appPwd, ADMIN_PWD: levelBValues.adminPwd, ...extra };
}

// level B runs every SQLNET script once with sqlplus and once with SQLcl behaviour (DBFLOW_SQLCLI)
export const levelBClients = ['sqlplus', 'sql'];

// the project modes and the fixture project of each, with the names the level C jobs install
export type ProjectMode = 'SINGLE' | 'MULTI' | 'FLEX';
export const projectModes: ProjectMode[] = ['SINGLE', 'MULTI', 'FLEX'];

export interface IFixtureProject {
	mode: ProjectMode;
	project: string;
	workspace: string;
	appId: string;                 // APP_ID of the level C job
	appUser: string;               // DB_APP_USER
	connectionUser: string;        // user a file of the app schema connects as (proxy for MULTI/FLEX)
	schemas: { data?: string, logic?: string, app: string };
	schemaFolders: string[];       // the folders under db/
	appSchemaFolder: string;       // db/<folder> of the app schema
	apexBase: string;              // FLEX: apex/, static/ and plugin/ hold <schema>/<workspace>/
	restBase: string;              // FLEX: rest/ holds <schema>/
	buildEnv: string;
	applyEnv: string;
	dbFluxState: Record<string, unknown>;  // the workspaceState of the same project as dbFlux project
}

function fixtureProject(mode: ProjectMode, p: Omit<IFixtureProject, 'mode' | 'buildEnv' | 'applyEnv' | 'dbFluxState'>): IFixtureProject {
	const schemaLines = [
		...(p.schemas.data ? [`DATA_SCHEMA=${p.schemas.data}`] : []),
		...(p.schemas.logic ? [`LOGIC_SCHEMA=${p.schemas.logic}`] : []),
		`APP_SCHEMA=${p.schemas.app}`,
	];
	return {
		mode,
		...p,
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
	};
}

export const fixtureProjects: Record<ProjectMode, IFixtureProject> = {
	// SINGLE: the schema folder matches DB_APP_USER
	SINGLE: fixtureProject('SINGLE', {
		project: 'demo', workspace: 'demo', appId: '18001', appUser: 'demo', connectionUser: 'demo',
		schemas: { app: 'demo' }, schemaFolders: ['demo'], appSchemaFolder: 'demo',
		apexBase: '', restBase: '',
	}),
	// MULTI: three schemas, reached through the proxy demo_multi_depl
	MULTI: fixtureProject('MULTI', {
		project: 'demo_multi', workspace: 'demo_multi', appId: '18002', appUser: 'demo_multi_depl', connectionUser: 'demo_multi_depl[demo_multi_app]',
		schemas: { data: 'demo_multi_data', logic: 'demo_multi_logic', app: 'demo_multi_app' },
		schemaFolders: ['demo_multi_data', 'demo_multi_logic', 'demo_multi_app'], appSchemaFolder: 'demo_multi_app',
		apexBase: '', restBase: '',
	}),
	// FLEX: the schemas are the folders under db/ (without their number), reached through the proxy demo_flex_depl.
	// apex/, static/, plugin/ and rest/ name the schema itself (dbFlow takes rest/<schema> literally)
	FLEX: fixtureProject('FLEX', {
		project: 'demo_flex', workspace: 'demo_flex_ws', appId: '18003', appUser: 'demo_flex_depl', connectionUser: 'demo_flex_depl[demo_flex_app]',
		schemas: { data: 'demo_flex_data', app: 'demo_flex_app' },
		schemaFolders: ['01_demo_flex_data', '02_demo_flex_app'], appSchemaFolder: '02_demo_flex_app',
		apexBase: 'demo_flex_app/demo_flex_ws/', restBase: 'demo_flex_app/',
	}),
};

// build.env and apply.env of the dbFlow project of the mode
export function dbFlowEnvFiles(mode: ProjectMode): Record<string, string> {
	const p = fixtureProjects[mode];
	return { 'build.env': p.buildEnv, 'apply.env': p.applyEnv };
}

// the secrets of the dbFlux project: the app password, keyed "<root>|<key>"
export function dbFluxSecrets(root: string): Record<string, string> {
	return { [`${root}|dbFlux_DB_APP_PWD`]: levelAValues.appPwd };
}

// dbFlow project, SQLNET, SINGLE, with the package spec
export function dbFlowSqlnetSingle(): Record<string, string> {
	return { ...dbFlowEnvFiles('SINGLE'), [packageSpecPath]: packageSpecSource };
}

// the REST placeholder values level A masks in a REST snapshot
export function levelARestPlaceholders(root: string): Record<string, string> {
	return {
		WORKSPACE: root, REST_URL: levelAValues.restUrl, REST_TOKEN_URL: levelAValues.restTokenUrl,
		REST_BASIC_B64: levelAValues.restBasicB64, REST_CLIENT_TOKEN: levelAValues.restClientToken,
	};
}

// dbFlow project, REST (always SINGLE)
export function dbFlowRest(): Record<string, string> {
	return {
		'build.env': 'PROJECT=demo\nPROJECT_MODE=SINGLE\nAPP_SCHEMA=demo\n',
		'apply.env': [
			'CONN_MODE=REST',
			'DB_APP_USER=demo',
			`REST_SQL_URL=${levelAValues.restUrl}`,
			`REST_OAUTH_TOKEN_URL=${levelAValues.restTokenUrl}`,
			`REST_OAUTH_BASIC_B64=${levelAValues.restBasicB64}`,
			`REST_CLIENT_TOKEN="${levelAValues.restClientToken}"`,
			'REST_APP_SCHEMA=DEMO',
			'REST_WORKSPACE=DEMO',
			'',
		].join('\n'),
		[packageSpecPath]: packageSpecSource,
	};
}

// the workspaceState and the secrets of the same REST project as dbFlux project
export const dbFluxRestState: Record<string, unknown> = {
	dbFlux_mode: 'dbFlux', dbFlux_PROJECT: 'demo', dbFlux_PROJECT_MODE: 'SINGLE', dbFlux_APP_SCHEMA: 'demo', dbFlux_CONN_MODE: 'REST',
	dbFlux_REST_SQL_URL: levelAValues.restUrl, dbFlux_REST_OAUTH_TOKEN_URL: levelAValues.restTokenUrl,
	dbFlux_REST_WORKSPACE: 'DEMO', dbFlux_REST_APP_SCHEMA: 'DEMO',
};

export function dbFluxRestSecrets(root: string): Record<string, string> {
	return {
		[`${root}|dbFlux_REST_OAUTH_BASIC_B64`]: levelAValues.restBasicB64,
		[`${root}|dbFlux_REST_CLIENT_TOKEN`]: levelAValues.restClientToken,
	};
}

// what token-only mode (REST_USES_OAUTH=FALSE) changes in the environment of an OAuth project. Level A proves
// it for every REST command, so level B replays the OAuth snapshots with it instead of a second set.
export const tokenOnlyEnv = { DBFLOW_REST_USES_OAUTH: 'FALSE', DBFLOW_REST_OAUTH_TOKEN_URL: '', DBFLOW_DBPASS: '' };
