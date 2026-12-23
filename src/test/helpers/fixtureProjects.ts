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
	restUrl: 'https://snapshot-ords.example/ords/demo/dbflow/deploy',
	restTokenUrl: 'https://snapshot-ords.example/ords/demo/oauth/token',
	restBasicB64: 'c25hcHNob3Q6Y2xpZW50',
};

// dbFlow project, SQLNET, SINGLE: the schema folder matches DB_APP_USER
export function dbFlowSqlnetSingle(): Record<string, string> {
	return {
		'build.env': 'PROJECT=demo\nPROJECT_MODE=SINGLE\nAPP_SCHEMA=demo\n',
		'apply.env': `DB_APP_USER=demo\nDB_APP_PWD=${levelAValues.appPwd}\nDB_ADMIN_USER=sys\nDB_TNS=${levelAValues.tns}\n`,
		[packageSpecPath]: packageSpecSource,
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
			'REST_APP_SCHEMA=DEMO',
			'REST_WORKSPACE=DEMO',
			'',
		].join('\n'),
		[packageSpecPath]: packageSpecSource,
	};
}
