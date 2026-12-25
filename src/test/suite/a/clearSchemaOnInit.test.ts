import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { GenerateDBFlowProjectProvider, State } from '../../../provider/GenerateDBFlowProjectProvider';
import { DBFlowConfigPanel } from '../../../ui/DBFlowConfigPanel';

suite('CLEAR_SCHEMA_ON_INIT (#32)', () => {
	let root: string;
	let panel: any;

	setup(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbflux-clear-schema-'));
		// a panel without webview, writing to the temp folder instead of the workspace
		panel = Object.create(DBFlowConfigPanel.prototype);
		panel.buildEnvPath = () => path.join(root, 'build.env');
		panel.applyEnvPath = () => path.join(root, 'apply.env');
		panel.shownRestInputs = { restUrlPrefix: '', restWorkspace: '' };
	});

	teardown(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	const msg = { projectName: 'demo', connMode: 'SQLNET', projectType: 'SINGLE', dbConnection: 'localhost:1521/freepdb1', dbAppUser: 'demo', dbAdminUser: 'sys' };
	const save = (m: any) => {
		const previous = panel.readState();
		panel.writeEnvFiles(panel.normalizeMessage(m, previous), previous);
		return fs.readFileSync(path.join(root, 'apply.env'), 'utf8');
	};
	const lines = (content: string, key: string) => content.split(/\r?\n/).filter(l => l.startsWith(`${key}=`));

	test('saving writes CLEAR_SCHEMA_ON_INIT=YES when the checkbox is set', () => {
		const apply = save({ ...msg, clearSchemaOnInit: true });
		assert.deepStrictEqual(lines(apply, 'CLEAR_SCHEMA_ON_INIT'), ['CLEAR_SCHEMA_ON_INIT=YES']);
	});

	test('saving writes CLEAR_SCHEMA_ON_INIT=NO by default', () => {
		const apply = save(msg);
		assert.deepStrictEqual(lines(apply, 'CLEAR_SCHEMA_ON_INIT'), ['CLEAR_SCHEMA_ON_INIT=NO']);
	});

	test('saving drops an existing DO_NOT_CLEAR_SCHEMA_ON_INIT line', () => {
		fs.writeFileSync(path.join(root, 'build.env'), 'PROJECT=demo\nPROJECT_MODE=SINGLE\n');
		fs.writeFileSync(path.join(root, 'apply.env'), 'CONN_MODE=SQLNET\nDO_NOT_CLEAR_SCHEMA_ON_INIT=YES\nMY_OWN=keep\n');
		const apply = save({ ...msg, clearSchemaOnInit: true });
		assert.ok(!apply.includes('DO_NOT_CLEAR_SCHEMA_ON_INIT'), apply);
		assert.deepStrictEqual(lines(apply, 'CLEAR_SCHEMA_ON_INIT'), ['CLEAR_SCHEMA_ON_INIT=YES']);
		assert.deepStrictEqual(lines(apply, 'MY_OWN'), ['MY_OWN=keep']);
	});

	test('the panel reads CLEAR_SCHEMA_ON_INIT and ignores the old name', () => {
		fs.writeFileSync(path.join(root, 'build.env'), 'PROJECT=demo\nPROJECT_MODE=SINGLE\n');
		fs.writeFileSync(path.join(root, 'apply.env'), 'CLEAR_SCHEMA_ON_INIT=yes\n');
		assert.strictEqual(panel.readState().clearSchemaOnInit, 'YES');

		fs.writeFileSync(path.join(root, 'apply.env'), 'DO_NOT_CLEAR_SCHEMA_ON_INIT=NO\n');
		assert.strictEqual(panel.readState().clearSchemaOnInit, 'NO');
	});

	test('the generator passes wiz_clear_schema_on_init to create_dbflow.sh', () => {
		const provider = Object.create(GenerateDBFlowProjectProvider.prototype) as GenerateDBFlowProjectProvider;
		const env = (state: Partial<State>) => {
			const task = provider.createCreateTask({ type: 'dbFlux', name: 'createDBFlow', runner: { runFile: 'create_dbflow.sh' } as any, state: state as State });
			return (task.execution as any).options.env;
		};

		assert.strictEqual(env({ projectName: 'demo', clearSchemaOnInit: 'YES' }).wiz_clear_schema_on_init, 'YES');
		assert.strictEqual(env({ projectName: 'demo' }).wiz_clear_schema_on_init, 'NO');
		assert.ok(!('wiz_do_not_clear_schema_on_init' in env({ projectName: 'demo' })));
	});
});
