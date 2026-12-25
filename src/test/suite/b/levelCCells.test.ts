import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { loadEnvironmentSnapshot } from '../../helpers/environmentSnapshot';
import { snapshotDir, testAssetsDir } from '../../helpers/paths';

// Every environment snapshot is replayed by a level C cell, in each job its mode belongs to. The cells of
// test/c/cells run here with the functions of test/c/lib/job.sh, but a replay only writes down its snapshot.

// Snapshots no cell replays yet, as "<job>: <snapshot>". Empty it when their cells exist (#47): an entry
// that a cell replays fails too.
const missingCells: string[] = [
	'sqlnet-single: compileFile.SQLNET.dbFlux-single',
	'sqlnet-single: compileFile.SQLNET.plugin-file',
	'sqlnet-single: compileFile.SQLNET.setup',
	'sqlnet-single: compileFile.SQLNET.static-css',
	'sqlnet-single: compileFile.SQLNET.static-file',
	'sqlnet-single: compileFile.SQLNET.static-js',
	'sqlnet-single: compileSchemas.SQLNET',
	'sqlnet-single: executeTestPackage.SQLNET.SINGLE',
	'sqlnet-single: executeTestPackageWithCodeCoverage.SQLNET.SINGLE',
	'sqlnet-single: executeTests.SQLNET.SINGLE',
	'sqlnet-single: exportAPEX.SQLNET.SINGLE',
	'sqlnet-single: exportAPEXPlugin.SQLNET.SINGLE',
	'sqlnet-single: exportCurrentPluginFile.SQLNET.SINGLE',
	'sqlnet-single: exportCurrentStaticFile.SQLNET.SINGLE',
	'sqlnet-single: exportObject.SQLNET.SINGLE',
	'sqlnet-single: exportPluginFiles.SQLNET.SINGLE',
	'sqlnet-single: exportREST.SQLNET.SINGLE',
	'sqlnet-single: exportSchema.SQLNET.SINGLE',
	'sqlnet-single: exportStaticFiles.SQLNET.SINGLE',
	'sqlnet-single: removeCurrentStaticFile.SQLNET.SINGLE',
	'sqlnet-single: runTrigger.SQLNET',
	'sqlnet-multi: compileFile.SQLNET.multi',
	'sqlnet-multi: compileFile.SQLNET.report',
	'sqlnet-multi: compileSchemas.SQLNET.multi',
	'sqlnet-multi: executeTestPackage.SQLNET.MULTI',
	'sqlnet-multi: executeTestPackageWithCodeCoverage.SQLNET.MULTI',
	'sqlnet-multi: executeTests.SQLNET.MULTI',
	'sqlnet-multi: executeTests.SQLNET.dbFlux-MULTI',
	'sqlnet-multi: exportAPEX.SQLNET.MULTI',
	'sqlnet-multi: exportAPEXPlugin.SQLNET.MULTI',
	'sqlnet-multi: exportCurrentPluginFile.SQLNET.MULTI',
	'sqlnet-multi: exportCurrentStaticFile.SQLNET.MULTI',
	'sqlnet-multi: exportObject.SQLNET.MULTI',
	'sqlnet-multi: exportPluginFiles.SQLNET.MULTI',
	'sqlnet-multi: exportREST.SQLNET.MULTI',
	'sqlnet-multi: exportSchema.SQLNET.MULTI',
	'sqlnet-multi: exportStaticFiles.SQLNET.MULTI',
	'sqlnet-multi: removeCurrentStaticFile.SQLNET.MULTI',
	'sqlnet-multi: runTrigger.SQLNET.multi',
	'sqlnet-flex: compileFile.SQLNET.flex',
	'sqlnet-flex: compileSchemas.SQLNET.flex',
	'sqlnet-flex: executeTestPackage.SQLNET.FLEX',
	'sqlnet-flex: executeTestPackageWithCodeCoverage.SQLNET.FLEX',
	'sqlnet-flex: executeTests.SQLNET.FLEX',
	'sqlnet-flex: exportAPEX.SQLNET.FLEX',
	'sqlnet-flex: exportAPEXPlugin.SQLNET.FLEX',
	'sqlnet-flex: exportCurrentPluginFile.SQLNET.FLEX',
	'sqlnet-flex: exportCurrentStaticFile.SQLNET.FLEX',
	'sqlnet-flex: exportObject.SQLNET.FLEX',
	'sqlnet-flex: exportPluginFiles.SQLNET.FLEX',
	'sqlnet-flex: exportREST.SQLNET.FLEX',
	'sqlnet-flex: exportSchema.SQLNET.FLEX',
	'sqlnet-flex: exportStaticFiles.SQLNET.FLEX',
	'sqlnet-flex: removeCurrentStaticFile.SQLNET.FLEX',
	'sqlnet-flex: runTrigger.SQLNET.flex',
	'rest-oauth: compileSchemas.REST',
	'rest-oauth: exportAPEX.REST',
	'rest-oauth: exportAPEXPlugin.REST',
	'rest-oauth: exportCurrentPluginFile.REST',
	'rest-oauth: exportCurrentStaticFile.REST',
	'rest-oauth: exportObject.REST',
	'rest-oauth: exportPluginFiles.REST',
	'rest-oauth: exportREST.REST',
	'rest-oauth: exportSchema.REST',
	'rest-oauth: exportStaticFiles.REST',
	'rest-oauth: removeCurrentStaticFile.REST',
	'rest-token: compileSchemas.REST',
	'rest-token: exportAPEX.REST',
	'rest-token: exportAPEXPlugin.REST',
	'rest-token: exportCurrentPluginFile.REST',
	'rest-token: exportCurrentStaticFile.REST',
	'rest-token: exportObject.REST',
	'rest-token: exportPluginFiles.REST',
	'rest-token: exportREST.REST',
	'rest-token: exportSchema.REST',
	'rest-token: exportStaticFiles.REST',
	'rest-token: removeCurrentStaticFile.REST',
];

const jobsOfMode: Record<string, string[]> = {
	SINGLE: ['sqlnet-single'],
	MULTI:  ['sqlnet-multi'],
	FLEX:   ['sqlnet-flex'],
	REST:   ['rest-oauth', 'rest-token'],
};

// the jobs that must replay a snapshot, by the mode its description names
function jobsOf(name: string): string[] {
	const { cell, description } = loadEnvironmentSnapshot(name);
	const mode = cell.endsWith(' / REST') ? 'REST' : /^dbFl(?:ow|ux) project, (SINGLE|MULTI|FLEX)\b/.exec(description ?? '')?.[1];
	assert.ok(mode, `${name}: the description names no project mode: ${description}`);
	return jobsOfMode[mode];
}

// dbFlow's test libraries, which the level B host has not: what job.sh calls of them while it only collects replays
const dbFlowStubs = `
case_value() { sed -n "s/^$2=//p" "$1" | head -n 1; }
fixture_layout() { echo "data logic app data logic app"; }
rest_base_url() { echo "http://ords.invalid/ords"; }
env_file_value() { :; }
rest_env() { :; }
log() { :; }
`;

const collectReplays = `
job_sh=$1
set -- "$2"
source "$job_sh"
trap - EXIT
BOOTSTRAP_OK=YES
mkdir -p "$STEPS_DIR" "$PROJECT_DIR"

# nothing reaches a database or a server, and no cell waits
sqlplus() { cat > /dev/null; }
sql() { cat > /dev/null; }
curl() { :; }
sleep() { :; }

cell_replay() { echo "$1" >> "$REPLAYS"; }
# only the replays run, no check and no other step
assert_step() {
	shift 4
	case "$1" in
		cell_replay|expect_replay) "$@" ;;
	esac
	return 0
}

for cell_file in "$C_DIR"/cells/*.sh; do
	source "$cell_file"
	"cells_$(basename "$cell_file" .sh)"
done
`;

suite('Level B: the level C cells replay every environment snapshot', () => {
	let tmp: string;

	setup(() => {
		tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-cells-'));
		const lib = path.join(tmp, 'dbflow', 'tests', 'lib');
		fs.mkdirSync(lib, { recursive: true });
		for (const name of ['common.sh', 'assert.sh', 'rest.sh', 'fixture.sh']) {
			fs.writeFileSync(path.join(lib, name), name === 'common.sh' ? `${dbFlowStubs}\nASSERT_RESULTS=()\n` : '');
		}
	});
	teardown(() => fs.rmSync(tmp, { recursive: true, force: true }));

	function replaysOf(job: string): string[] {
		const replays = path.join(tmp, `${job}.replays`);
		fs.writeFileSync(replays, '');
		execFileSync('bash', ['-c', collectReplays, 'test', path.join(testAssetsDir, 'c', 'lib', 'job.sh'), job], {
			stdio: ['ignore', 'ignore', 'pipe'],
			env: {
				PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp, REPLAYS: replays, DB_SYS_PWD: 'none',
				HARNESS_DBFLOW: path.join(tmp, 'dbflow'), HARNESS_WORK: path.join(tmp, 'work'), HARNESS_CASE_OUT: path.join(tmp, 'out'),
			},
		});
		return fs.readFileSync(replays, 'utf8').split('\n').filter(name => name !== '');
	}

	test('each snapshot in every job of its mode', () => {
		const snapshots = fs.readdirSync(snapshotDir).filter(file => file.endsWith('.json')).map(file => path.basename(file, '.json'));
		const missing: string[] = [];
		for (const job of Object.values(jobsOfMode).flat()) {
			const replays = replaysOf(job);
			missing.push(...snapshots.filter(name => jobsOf(name).includes(job) && !replays.includes(name)).map(name => `${job}: ${name}`));
		}

		assert.deepStrictEqual(missing.filter(entry => !missingCells.includes(entry)), [], 'no cell in test/c/cells replays these snapshots');
		assert.deepStrictEqual(missingCells.filter(entry => !missing.includes(entry)), [], 'a cell replays these now: remove them from missingCells');
	});
});
