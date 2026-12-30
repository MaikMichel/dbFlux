import * as assert from 'assert';
import * as vscode from 'vscode';
import { isInDbFolder, isInTestFolder } from '../../../extension';
import { stubMessages } from '../../helpers/commandDriver';
import { ViewFileDecorationProvider } from '../../../provider/ViewFileDecorationProvider';
import { DBLockTreeView } from '../../../ui/DBLockTreeView';
import { ConfigurationManager } from '../../../helper/ConfigurationManager';
import { dbFlowSqlnetSingle, fixtureProjects, packageSpecPath, packageSpecSource } from '../../helpers/fixtureProjects';
import { contributedCommands as manifestCommands } from '../../helpers/manifest';
import { captureTaskProviders, providerTypes } from '../../helpers/taskProviders';
import { clearTestWorkspace, testWorkspaceRoot, writeProjectFiles } from '../../helpers/testProject';

// Issue #42: "Reload dbFlux" fails when dbLock is enabled
suite('Reload dbFlux', () => {

  const dbLockCommands = [
    'dbflux.dblock.treeview.item_clicked',
    'dbflux.dblock.treeview.view_refresh'
  ];

  // #45: the commands package.json contributes; a dbFlow project registers all of them except the dbFlux-only ones
  const dbFluxOnlyCommands = ['dbFlux.removeConfiguration'];
  const contributedCommands = manifestCommands();

  function disposeAll(context: vscode.ExtensionContext) {
    for (const sub of context.subscriptions.splice(0)) {
      sub.dispose();
    }
  }

  // The test host has no dbFlux project workspace, so activate() never reaches the dbLock branch.
  // This test therefore runs the same create / dispose / create cycle the reload performs on the dbLock tree view.
  test('dbLock tree view can be recreated after its subscriptions are disposed', async () => {
    const context = { subscriptions: [] } as unknown as vscode.ExtensionContext;

    for (let i = 0; i < 3; i++) {
      const decoProvider = new ViewFileDecorationProvider(context);
      context.subscriptions.push(decoProvider);
      assert.doesNotThrow(() => new DBLockTreeView(decoProvider), `run ${i + 1}: DBLockTreeView must not register its commands twice`);

      const registered = await vscode.commands.getCommands(true);
      for (const cmd of dbLockCommands) {
        assert.ok(registered.includes(cmd), `run ${i + 1}: ${cmd} must be registered`);
      }

      disposeAll(context);

      const afterDispose = await vscode.commands.getCommands(true);
      for (const cmd of dbLockCommands) {
        assert.ok(!afterDispose.includes(cmd), `run ${i + 1}: ${cmd} must be unregistered after dispose`);
      }
    }
  });

  test('running "Reload dbFlux" twice keeps the global commands registered', async () => {
    const ext = vscode.extensions.getExtension('MaikMichel.dbflow');
    assert.ok(ext, 'extension must be present');
    await ext.activate();

    const globalCommands = [
      'dbFlux.reloadExtension',
      'dbFlux.initializeProject',
      'dbFlux.initialize.dbFlow.Project',
      'dbFlux.wrapLogSelection'
    ];

    for (let i = 0; i < 2; i++) {
      await vscode.commands.executeCommand('dbFlux.reloadExtension');

      const registered = await vscode.commands.getCommands(true);
      for (const cmd of globalCommands) {
        assert.ok(registered.includes(cmd), `reload ${i + 1}: ${cmd} must be registered`);
      }
    }
  });

  // the context activate got: every task provider keeps it (the test host gives no other way to its workspaceState)
  async function extensionContext(): Promise<vscode.ExtensionContext> {
    const capture = captureTaskProviders();
    try {
      await vscode.commands.executeCommand('dbFlux.reloadExtension');
      return (capture.live()[0].provider as unknown as { context: vscode.ExtensionContext }).context;
    } finally {
      capture.restore();
    }
  }

  // Issue #54 (the test deferred from #42): activate() reaches the dbLock branch with a project in the workspace.
  // #45: a dbFlow project (build.env) registers every command but the dbFlux-only ones, a dbFlux project
  // (workspaceState of the real extension context) registers all of them
  for (const kind of ['dbFlow', 'dbFlux'] as const) {
    test(`with a ${kind} project and dbLock enabled, "Reload dbFlux" runs twice and keeps one task provider per type`, async () => {
      const ext = vscode.extensions.getExtension('MaikMichel.dbflow');
      assert.ok(ext, 'extension must be present');
      await ext.activate();

      const originals = {
        isDBLockEnabled: ConfigurationManager.isDBLockEnabled,
        showErrorMessage: vscode.window.showErrorMessage,
      };
      const errors: string[] = [];
      const context = await extensionContext();
      const dbFluxState = fixtureProjects.SINGLE.dbFluxState;
      if (kind === 'dbFlow') {
        writeProjectFiles(testWorkspaceRoot(), dbFlowSqlnetSingle());
      } else {
        writeProjectFiles(testWorkspaceRoot(), { [packageSpecPath]: packageSpecSource });
        for (const [key, value] of Object.entries(dbFluxState)) {
          await context.workspaceState.update(key, value);
        }
      }
      const capture = captureTaskProviders();
      (ConfigurationManager as any).isDBLockEnabled = () => true;
      (vscode.window as any).showErrorMessage = async (msg: string) => { errors.push(msg); return undefined; };

      try {
        for (let i = 0; i < 2; i++) {
          await vscode.commands.executeCommand('dbFlux.reloadExtension');

          assert.deepStrictEqual(errors.filter(e => e.startsWith('dbFlux: Reload failed')), [], `reload ${i + 1}`);
          const registered = await vscode.commands.getCommands(true);
          const expected = [...dbLockCommands, ...contributedCommands.filter(cmd => kind === 'dbFlux' || !dbFluxOnlyCommands.includes(cmd))];
          assert.deepStrictEqual(expected.filter(cmd => !registered.includes(cmd)), [], `reload ${i + 1}: every command must be registered`);
          assert.deepStrictEqual(capture.live().map(r => r.provider.constructor.name).sort(), providerTypes, `reload ${i + 1}: one task provider per type`);
        }
        // activate refreshes the dbLock tree 100 ms later; without a dbLock URL that shows an error,
        // which must land here and not in the next test
        await new Promise(resolve => setTimeout(resolve, 500));
      } finally {
        capture.restore();
        (ConfigurationManager as any).isDBLockEnabled = originals.isDBLockEnabled;
        (vscode.window as any).showErrorMessage = originals.showErrorMessage;
        for (const key of Object.keys(dbFluxState)) {
          await context.workspaceState.update(key, undefined);
        }
        clearTestWorkspace();
        // back to the empty workspace the other tests expect
        await vscode.commands.executeCommand('dbFlux.reloadExtension');
      }
    });
  }

  // #139: createDBFlow runs in a folder dbFlux is not active in yet
  test('the end of createDBFlow activates a new dbFlow project', async () => {
    const ext = vscode.extensions.getExtension('MaikMichel.dbflow');
    assert.ok(ext, 'extension must be present');
    await ext.activate();
    clearTestWorkspace();
    await vscode.commands.executeCommand('dbFlux.reloadExtension');
    const active = async () => (await vscode.commands.getCommands(true)).includes('dbFlux.compileFile');
    assert.strictEqual(await active(), false, 'not active without a project');

    const messages = stubMessages();
    try {
      writeProjectFiles(testWorkspaceRoot(), dbFlowSqlnetSingle());
      await vscode.tasks.executeTask(new vscode.Task({ type: 'dbFlux', name: 'createDBFlow' }, vscode.TaskScope.Workspace, 'createDBFlow', 'dbFlux',
        new vscode.ShellExecution('true')));
      for (let i = 0; i < 100 && !(await active()); i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.strictEqual(await active(), true, 'the project commands are registered');
      assert.deepStrictEqual(messages.infos, ['dbFlow Project initialized, reloading extension settings']);
    } finally {
      messages.dispose();
      clearTestWorkspace();
      await vscode.commands.executeCommand('dbFlux.reloadExtension');
    }
  }).timeout(20000);

  test('the utPLSQL package commands follow the name of the db folder', () => {
    const original = ConfigurationManager.getDBFolderName;
    try {
      assert.ok(isInTestFolder('db/demo/tests/packages/test_demo.pks'));
      assert.ok(!isInTestFolder('db/demo/sources/packages/demo.pks'));
      (ConfigurationManager as any).getDBFolderName = () => 'database';
      assert.ok(isInTestFolder('database/demo/tests/packages/test_demo.pks'));
      assert.ok(!isInTestFolder('db/demo/tests/packages/test_demo.pks'));
    } finally {
      (ConfigurationManager as any).getDBFolderName = original;
    }
  });

  test('Export DB Object and Lock current File follow the name of the db folder (#145)', async () => {
    const manifest = vscode.extensions.getExtension('MaikMichel.dbflow')!.packageJSON;
    for (const id of ['dbFlux.exportObject', 'dbFlux.lockCurrentFile']) {
      const { enablement } = manifest.contributes.commands.find((c: { command: string }) => c.command === id);
      assert.match(enablement, /\bisInDbFolder\b/);
      assert.doesNotMatch(enablement, /\)db\(/);
    }

    const original = ConfigurationManager.getDBFolderName;
    try {
      assert.ok(isInDbFolder('db/demo/tables/demo.sql'));
      assert.ok(!isInDbFolder('db/readme.md'));
      assert.ok(!isInDbFolder('static/f100/src/js/demo.js'));
      (ConfigurationManager as any).getDBFolderName = () => 'database';
      assert.ok(isInDbFolder('database/demo/tables/demo.sql'));
      assert.ok(!isInDbFolder('db/demo/tables/demo.sql'));
    } finally {
      (ConfigurationManager as any).getDBFolderName = original;
    }
  });

  // #45: the commands hidden by "dbLockEnabled" and "isDBFluxMode" are refused by not being registered at all
  test('with a dbFlow project and dbLock disabled, the dbLock and dbFlux-only commands are not registered', async () => {
    const ext = vscode.extensions.getExtension('MaikMichel.dbflow');
    assert.ok(ext, 'extension must be present');
    await ext.activate();

    const originalIsDBLockEnabled = ConfigurationManager.isDBLockEnabled;
    writeProjectFiles(testWorkspaceRoot(), dbFlowSqlnetSingle());
    (ConfigurationManager as any).isDBLockEnabled = () => false;

    try {
      await vscode.commands.executeCommand('dbFlux.reloadExtension');

      const registered = await vscode.commands.getCommands(true);
      assert.ok(registered.includes('dbFlux.compileFile'), 'the project commands are registered');
      const notRegistered = [...dbLockCommands, 'dbFlux.lockCurrentFile', 'dbFlux.unlockCurrentFile', 'dbFlux.refreshLockedFiles', ...dbFluxOnlyCommands];
      assert.deepStrictEqual(notRegistered.filter(cmd => registered.includes(cmd)), []);
    } finally {
      (ConfigurationManager as any).isDBLockEnabled = originalIsDBLockEnabled;
      clearTestWorkspace();
      await vscode.commands.executeCommand('dbFlux.reloadExtension');
    }
  });
});
