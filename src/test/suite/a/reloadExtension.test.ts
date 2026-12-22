import * as assert from 'assert';
import * as vscode from 'vscode';
import { ViewFileDecorationProvider } from '../../../provider/ViewFileDecorationProvider';
import { DBLockTreeView } from '../../../ui/DBLockTreeView';

// Issue #42: "Reload dbFlux" fails when dbLock is enabled
suite('Reload dbFlux', () => {

  const dbLockCommands = [
    'dbflux.dblock.treeview.item_clicked',
    'dbflux.dblock.treeview.view_refresh'
  ];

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
});
