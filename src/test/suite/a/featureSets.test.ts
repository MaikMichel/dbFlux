import * as assert from 'assert';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { registerAddFeatureSet, registerSyncFeatureSet } from '../../../provider/FeatureStoreProvider';
import { CommandDriver } from '../../helpers/commandDriver';
import { dbFlowEnvFiles } from '../../helpers/fixtureProjects';
import { stubQuickInputs } from '../../helpers/quickInputs';
import { clearTestWorkspace, fakeContext, testWorkspaceRoot, waitUntil, writeProjectFiles } from '../../helpers/testProject';

// Level A: Add FeatureSet as SubModule adds a git repo as submodule below .featureSets/, records it in
// .featureCatalog and copies its files into the project as its manifest.json says (#SCHEMA# is picked).
// Sync FeatureSet from SubModule copies them again from the (pulled) submodule.
// The feature repo is a local repo, added by its file:// URL.

const git = (cwd: string, args: string) =>
	execSync(`git -c user.name=dbflux -c user.email=dbflux@example.com -c commit.gpgsign=false ${args}`, { cwd, stdio: 'pipe' }).toString();

function manifest(version: string) {
	return {
		feature: 'logging',
		version,
		replacers: [{ title: 'Schema for the logging package', marker: '#SCHEMA#', type: 'SCHEMA' }],
		instructions: [
			{ file: 'src/log_pkg.pks', target: 'db/#SCHEMA#/sources/packages/log_pkg.pks' },
			{ file: 'src/log_init.sql', target: 'db/#SCHEMA#/dml/init/log_init.sql', initial: true },
		],
	};
}

// the feature repo with the files of the version
function commitFeature(repo: string, version: string): void {
	writeProjectFiles(repo, {
		'manifest.json': JSON.stringify(manifest(version), null, 2),
		'src/log_pkg.pks': `-- log_pkg ${version}\n`,
		'src/log_init.sql': `-- log_init ${version}\n`,
		'readme.md': '# logging\n',
	});
	git(repo, 'add -A');
	git(repo, `commit -q -m ${version}`);
}

suite('FeatureSets', function () {
	this.timeout(20000);
	let driver: CommandDriver;
	let inputs: ReturnType<typeof stubQuickInputs>;
	let repo: string;
	let picks: string[][];
	let pickSchema: boolean;
	const gitEnv = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'];
	const savedEnv: Record<string, string | undefined> = {};

	const root = () => testWorkspaceRoot();
	const read = (relativePath: string) => fs.readFileSync(path.join(root(), relativePath), 'utf8');
	const catalog = () => fs.existsSync(path.join(root(), '.featureCatalog')) ? JSON.parse(read('.featureCatalog')) : undefined;

	setup(() => {
		clearTestWorkspace();
		// git refuses file:// submodules unless the protocol is allowed
		for (const key of gitEnv) {
			savedEnv[key] = process.env[key];
		}
		Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'protocol.file.allow', GIT_CONFIG_VALUE_0: 'always' });

		repo = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-feature-'))), 'logging_featureset');
		fs.mkdirSync(repo);
		git(repo, 'init -q -b main');
		commitFeature(repo, '1.0.0');

		writeProjectFiles(root(), { ...dbFlowEnvFiles('SINGLE'), 'db/demo/tables/.gitkeep': '' });
		git(root(), 'init -q -b main');
		git(root(), 'add -A');
		git(root(), 'commit -q -m init');

		picks = [];
		pickSchema = true;
		driver = new CommandDriver(fakeContext(), {
			quickPick: items => {
				const list = items as vscode.QuickPickItem[];
				picks.push(list.map(item => item.label));
				return pickSchema ? list.find(item => item.label === 'demo') : undefined;
			},
		});
		inputs = stubQuickInputs({ inputBox: () => `file://${repo}` });
	});

	teardown(() => {
		driver.dispose();
		inputs.dispose();
		for (const key of gitEnv) {
			if (savedEnv[key] === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = savedEnv[key];
			}
		}
		fs.rmSync(path.dirname(repo), { recursive: true, force: true });
		clearTestWorkspace();
	});

	async function addFeatureSet(): Promise<void> {
		const handler = await driver.register(ctx => registerAddFeatureSet('dbFlux.addFeatureSet', ctx));
		await handler();
		await waitUntil(() => catalog()?.features[0]?.state === 'APPLIED' || driver.run.errors.length > 0 || driver.run.warnings.length > 0,
			() => `no applied catalog: ${JSON.stringify(catalog())}`, 15000);
	}

	test('Add FeatureSet adds the repo as submodule and copies its files into the picked schema', async () => {
		await addFeatureSet();

		assert.deepStrictEqual(driver.run.errors, []);
		assert.deepStrictEqual(driver.run.warnings, []);
		assert.ok(read('.gitmodules').includes('path = .featureSets/logging_featureset'), read('.gitmodules'));
		assert.strictEqual(read('db/demo/sources/packages/log_pkg.pks'), '-- log_pkg 1.0.0\n');
		assert.strictEqual(read('db/demo/dml/init/log_init.sql'), '-- log_init 1.0.0\n');
		// the schema is picked from the schema folders under db/
		assert.deepStrictEqual(picks, [['demo']]);

		const feature = catalog().features[0];
		assert.strictEqual(feature.feature, 'logging');
		assert.strictEqual(feature.version, '1.0.0');
		assert.strictEqual(feature.folder, 'logging_featureset');
		assert.strictEqual(feature.url, `file://${repo}`);
		assert.strictEqual(feature.replacers[0].assigned, 'demo');
		assert.deepStrictEqual(feature.instructions.map((i: { written: string }) => i.written), ['db/demo/sources/packages/log_pkg.pks', 'db/demo/dml/init/log_init.sql']);
		assert.deepStrictEqual(driver.run.infos, ['FeatureSet written to your project']);
	});

	test('Add FeatureSet with the schema question cancelled copies nothing, Sync FeatureSet asks again', async () => {
		pickSchema = false;
		await addFeatureSet();

		assert.deepStrictEqual(driver.run.warnings, ['dbFlux: No schema chosen, no files were copied. Run "Sync FeatureSet from SubModule" to copy them.']);
		assert.deepStrictEqual(driver.run.infos, []);
		assert.deepStrictEqual(fs.readdirSync(path.join(root(), 'db')), ['demo']);
		assert.deepStrictEqual(fs.readdirSync(path.join(root(), 'db/demo')), ['tables']);

		pickSchema = true;
		inputs.dispose();
		inputs = stubQuickInputs({ quickPick: items => items.find(item => item.label === 'logging_featureset') });
		const sync = await driver.register(ctx => registerSyncFeatureSet('dbFlux.syncFeatureSet', ctx));
		await sync();
		await waitUntil(() => catalog().features[0].state === 'APPLIED', () => `not synced: ${JSON.stringify(catalog())}`);

		assert.strictEqual(read('db/demo/sources/packages/log_pkg.pks'), '-- log_pkg 1.0.0\n');
		assert.deepStrictEqual(picks, [['demo'], ['demo']]);
	});

	test('Add FeatureSet of a repo without manifest.json warns and copies nothing', async () => {
		fs.rmSync(path.join(repo, 'manifest.json'));
		git(repo, 'commit -q -am "no manifest"');
		const handler = await driver.register(ctx => registerAddFeatureSet('dbFlux.addFeatureSet', ctx));
		await handler();
		await waitUntil(() => driver.run.warnings.length > 0, () => 'no warning');

		assert.deepStrictEqual(driver.run.warnings, ['Repository has no manifest.json defined!']);
		assert.strictEqual(catalog(), undefined);
	});

	test('a new version in the submodule is announced, Sync FeatureSet copies it with the assigned schema and keeps initial files', async () => {
		await addFeatureSet();
		fs.writeFileSync(path.join(root(), 'db/demo/dml/init/log_init.sql'), '-- my init\n');
		commitFeature(repo, '1.1.0');
		git(path.join(root(), '.featureSets/logging_featureset'), 'pull -q');

		// registering announces the new version
		driver.run.infos.length = 0;
		await driver.register(ctx => registerAddFeatureSet('dbFlux.addFeatureSet', ctx));
		assert.deepStrictEqual(driver.run.infos, ['dbFlux: FeatureSet: logging is here with a new version 1.1.0']);

		driver.run.infos.length = 0;
		picks.length = 0;
		inputs.dispose();
		inputs = stubQuickInputs({ quickPick: items => items.find(item => item.label === 'logging_featureset') });
		const sync = await driver.register(ctx => registerSyncFeatureSet('dbFlux.syncFeatureSet', ctx));
		await sync();
		await waitUntil(() => catalog().features[0].version === '1.1.0' && catalog().features[0].state === 'APPLIED', () => `not synced: ${JSON.stringify(catalog())}`);

		assert.deepStrictEqual(driver.run.errors, []);
		assert.strictEqual(read('db/demo/sources/packages/log_pkg.pks'), '-- log_pkg 1.1.0\n');
		assert.strictEqual(read('db/demo/dml/init/log_init.sql'), '-- my init\n');
		// the schema stays assigned, nothing is asked again
		assert.deepStrictEqual(picks, []);
		assert.deepStrictEqual(inputs.run.shown.map(shown => shown.items), [['logging_featureset']]);
		assert.strictEqual(catalog().features.length, 1);
	});
});
