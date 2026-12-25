import * as assert from 'assert';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ShellExecution } from 'vscode';

import { GenerateDBFlowProjectProvider, State } from '../../../provider/GenerateDBFlowProjectProvider';
import { stripAnsi } from '../../helpers/environmentSnapshot';
import { levelAValues, levelBValues } from '../../helpers/fixtureProjects';
import { shellDir } from '../../helpers/paths';
import { createScriptProject } from '../../helpers/testProject';

// Level B of Initialize Project structure (dbFlow) and Convert Project to dbFlow: create_dbflow.sh and
// gen_dbflow.sh run with bash in a temp project. A fake git on PATH records its calls; its
// "submodule add" puts a fake dbFlow setup.sh into .dbFlow, which records its arguments and the wiz_* env.
// The env comes from the provider (level A: a/dbFlowConfig.test.ts), with the level B passwords (a space each).

const fakeGit = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG_DIR/git.log"
case "$1" in
  init) mkdir -p .git ;;
  submodule) dir="\${@: -1}"; mkdir -p "$dir"; cp "$FAKE_SETUP" "$dir/setup.sh"; chmod +x "$dir/setup.sh" ;;
esac
exit 0
`;

const fakeSetup = `#!/usr/bin/env bash
printf '%s\\n' "$@" > "$FAKE_LOG_DIR/setup.args"
env | grep -E '^(wiz_|env_only=)' | sort > "$FAKE_LOG_DIR/setup.env"
exit \${FAKE_SETUP_EXIT:-0}
`;

interface IRun { code: number, plain: string, git: string[], setupArgs?: string[], setupEnv?: Record<string, string> }

function wizEnv(state: Partial<State>): Record<string, string> {
	const provider = Object.create(GenerateDBFlowProjectProvider.prototype) as GenerateDBFlowProjectProvider;
	const task = provider.createCreateTask({ type: 'dbFlux', name: 'createDBFlow', runner: { runFile: 'create_dbflow.sh' } as any, state: state as State });
	return (task.execution as ShellExecution).options!.env as Record<string, string>;
}

const sqlnetState: Partial<State> = {
	connMode: 'SQLNET', projectName: 'demo', projectType: 'SINGLE', buildBranch: 'build', createChangelogs: 'No', changeLogSchema: 'demo',
	dbConnection: levelBValues.tns, dbAdminUser: 'sys', dbAdminPwd: levelBValues.adminPwd, dbAppUser: 'demo', dbAppPwd: levelBValues.appPwd,
	depotPath: '_depot', stageBranch: 'develop', sqlcli: 'sqlplus', includeDefaultTools: 'Yes', defaultApps: '1000', defaulsModules: 'api',
	logtopath: '_logs', clearSchemaOnInit: 'NO', envOnly: 'NO',
};

const restState: Partial<State> = {
	...sqlnetState, connMode: 'REST', dbConnection: '', dbAdminPwd: '', dbAppPwd: '',
	restWorkspace: 'demo', restAppSchema: 'DEMO', restSqlUrl: levelAValues.restUrl, restOauthTokenUrl: levelAValues.restTokenUrl,
	restAppIdMap: '1000:2000', restOauthBasicB64: 'b64 with space', restUsesOauth: 'TRUE',
};

suite('Level B: create_dbflow.sh and gen_dbflow.sh (fake git, fake dbFlow setup.sh)', () => {
	let project: string;
	let fakes: string;

	setup(() => {
		project = createScriptProject({ 'db/demo/.gitkeep': '' });
		fakes = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-b-fake-git-')));
		fs.mkdirSync(path.join(fakes, 'bin'));
		fs.writeFileSync(path.join(fakes, 'bin', 'git'), fakeGit, { mode: 0o755 });
		fs.writeFileSync(path.join(fakes, 'setup.sh'), fakeSetup, { mode: 0o755 });
	});

	teardown(() => {
		fs.rmSync(project, { recursive: true, force: true });
		fs.rmSync(fakes, { recursive: true, force: true });
	});

	function run(script: string, env: Record<string, string>): IRun {
		const result = spawnSync('bash', [path.join(shellDir, script)], {
			cwd: project,
			encoding: 'utf8',
			timeout: 30000,
			env: {
				PATH: `${path.join(fakes, 'bin')}${path.delimiter}${process.env.PATH}`,
				HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '',
				FAKE_LOG_DIR: fakes, FAKE_SETUP: path.join(fakes, 'setup.sh'),
				...env,
			},
		});
		const read = (file: string) => fs.existsSync(path.join(fakes, file)) ? fs.readFileSync(path.join(fakes, file), 'utf8').trimEnd().split('\n') : undefined;
		const setupEnv = read('setup.env');
		return {
			code: result.status ?? 1,
			plain: stripAnsi(result.stdout + result.stderr),
			git: read('git.log') ?? [],
			setupArgs: read('setup.args'),
			setupEnv: setupEnv && Object.fromEntries(setupEnv.map(l => [l.substring(0, l.indexOf('=')), l.substring(l.indexOf('=') + 1)])),
		};
	}

	test('create_dbflow.sh (SQLNET): inits git, adds dbFlow as submodule and runs its setup wizard with the wiz_* env', () => {
		const env = wizEnv(sqlnetState);
		const r = run('create_dbflow.sh', env);

		assert.strictEqual(r.code, 0, r.plain);
		assert.deepStrictEqual(r.git, ['init', 'submodule add --force https://github.com/MaikMichel/dbFlow.git .dbFlow']);
		assert.deepStrictEqual(r.setupArgs, ['-g', 'demo', '-w']);
		assert.deepStrictEqual(r.setupEnv, env, 'every wiz_* value arrives unchanged, the passwords with their space');
		assert.match(r.plain, /Connection:\s+fake-db:1521\/freepdb1/);
		assert.doesNotMatch(r.plain, /REST SQL URL/);
	});

	test('create_dbflow.sh (REST): prints the REST settings, never a password or the OAuth client', () => {
		const env = wizEnv(restState);
		const r = run('create_dbflow.sh', { ...env, wiz_db_app_pwd: levelBValues.appPwd });

		assert.strictEqual(r.code, 0, r.plain);
		assert.deepStrictEqual([r.setupEnv?.wiz_conn_mode, r.setupEnv?.wiz_rest_sql_url, r.setupEnv?.wiz_app_id_map, r.setupEnv?.wiz_rest_oauth_basic_b64],
			['REST', levelAValues.restUrl, '1000:2000', 'b64 with space']);
		assert.match(r.plain, new RegExp(`REST SQL URL:\\s+${levelAValues.restUrl}`));
		assert.doesNotMatch(r.plain, /Connection:/);
		for (const secret of ['b64 with space', levelBValues.appPwd]) {
			assert.ok(!r.plain.includes(secret), `${secret} is printed:\n${r.plain}`);
		}
	});

	test('create_dbflow.sh (REST, token only): hands over the client token without printing it, and names no OAuth URL', () => {
		const token = 'client "token" $x';
		const r = run('create_dbflow.sh', wizEnv({ ...restState, restUsesOauth: 'FALSE', restOauthTokenUrl: '', restOauthBasicB64: '', restClientToken: token }));

		assert.strictEqual(r.code, 0, r.plain);
		assert.deepStrictEqual([r.setupEnv?.wiz_rest_uses_oauth, r.setupEnv?.wiz_rest_client_token, r.setupEnv?.wiz_rest_oauth_basic_b64], ['FALSE', token, '']);
		assert.match(r.plain, /REST Uses OAuth:\s+FALSE/);
		assert.match(r.plain, /REST Client Token:\s+new value/);
		assert.doesNotMatch(r.plain, /REST OAuth URL/);
		assert.ok(!r.plain.includes(token), r.plain);
	});

	test('create_dbflow.sh (REST): without a new client token it says the one of apply.env is kept', () => {
		const r = run('create_dbflow.sh', wizEnv(restState));

		assert.match(r.plain, /REST OAuth URL:\s+https:/);
		assert.match(r.plain, /REST Client Token:\s+from apply\.env/);
	});

	test('create_dbflow.sh: Environment only adds -e', () => {
		const r = run('create_dbflow.sh', wizEnv({ ...sqlnetState, envOnly: 'YES' }));

		assert.deepStrictEqual(r.setupArgs, ['-g', 'demo', '-w', '-e']);
	});

	test('create_dbflow.sh: an existing repository and dbFlow submodule are pulled, not added again', () => {
		fs.mkdirSync(path.join(project, '.git'));
		fs.mkdirSync(path.join(project, '.dbFlow'));
		fs.copyFileSync(path.join(fakes, 'setup.sh'), path.join(project, '.dbFlow', 'setup.sh'));
		const r = run('create_dbflow.sh', wizEnv(sqlnetState));

		assert.strictEqual(r.code, 0, r.plain);
		assert.deepStrictEqual(r.git, ['pull']);
		assert.deepStrictEqual(r.setupArgs, ['-g', 'demo', '-w']);
	});

	test('create_dbflow.sh: a failing setup wizard fails the task', () => {
		const r = run('create_dbflow.sh', { ...wizEnv(sqlnetState), FAKE_SETUP_EXIT: '3' });

		assert.strictEqual(r.code, 3);
	});

	test('gen_dbflow.sh: inits git and adds dbFlow as submodule, without running its setup', () => {
		const r = run('gen_dbflow.sh', { DBFLOW_DBTNS: levelBValues.tns, DBFLOW_DBUSER: 'demo', DBFLOW_DBPASS: levelBValues.appPwd });

		assert.strictEqual(r.code, 0, r.plain);
		assert.deepStrictEqual(r.git, ['init', 'submodule add --force https://github.com/MaikMichel/dbFlow.git .dbFlow']);
		assert.strictEqual(r.setupArgs, undefined);
		assert.match(r.plain, /dbFlow initialized/);
		assert.ok(!r.plain.includes(levelBValues.appPwd), r.plain);
	});

	test('gen_dbflow.sh: an existing dbFlow submodule is pulled', () => {
		fs.mkdirSync(path.join(project, '.git'));
		fs.mkdirSync(path.join(project, '.dbFlow'));
		const r = run('gen_dbflow.sh', {});

		assert.strictEqual(r.code, 0, r.plain);
		assert.deepStrictEqual(r.git, ['pull']);
	});
});
