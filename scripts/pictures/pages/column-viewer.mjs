// docs/site/guides/column-viewer.md: the one picture of the guide. It needs no database.
import { createEditor, fillPanel, reloadWindow, unpackState } from '../lib/steps.mjs';
import { LARGE, openFolder } from '../lib/vscode.mjs';

export default async function takePictures({ vscode, output, temp }) {
  const folder = unpackState('testing', temp);
  const code = await openFolder(vscode, folder);
  const { window, wait } = code;
  const { open } = createEditor(code, folder);

  try {
    await fillPanel(code);
    await code.panel.getByText('Save Configuration').click();
    await reloadWindow(code);

    await open('db/todo/tables/tasks.sql');
    await window.keyboard.press('Control+Shift+KeyT');
    const view = window.locator('.pane', { hasText: 'Column Viewer' });
    await view.locator('.monaco-list-row', { hasText: 'title' }).first().waitFor({ timeout: 15000 });
    await open('db/todo/sources/packages/task_api.pkb');
    await code.resize(LARGE);
    await code.command('Notifications: Clear All Notifications');
    await wait(500);
    await output.still(code, 'columns');
  } catch (error) {
    await output.still(code, 'when-it-failed').catch(() => undefined);
    throw error;
  } finally {
    await code.close();
  }
}
