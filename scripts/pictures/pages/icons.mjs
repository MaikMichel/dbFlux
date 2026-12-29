// docs/site/guides/icons.md: the one picture of the guide. It needs no database.
import fs from 'node:fs';
import path from 'node:path';

import { unpackState } from '../lib/steps.mjs';
import { openFolder, SMALL } from '../lib/vscode.mjs';

const FOLDERS = ['apex', 'db', 'static', 'todo', 'sources', 'packages', 'tables'];

export default async function takePictures({ vscode, output, temp }) {
  const folder = unpackState('testing', temp);
  fs.mkdirSync(path.join(folder, '.vscode'), { recursive: true });
  fs.writeFileSync(path.join(folder, '.vscode/settings.json'), JSON.stringify({ 'workbench.iconTheme': 'dbflux-icons' }));
  const code = await openFolder(vscode, folder);
  const { window, wait } = code;

  try {
    await code.showSideBar(true);
    await code.command('File: Focus on Files Explorer');
    for (const name of FOLDERS) {
      const row = window.locator('.explorer-folders-view .monaco-list-row[aria-level]', { has: window.getByText(name, { exact: true }) }).last();
      if (await row.getAttribute('aria-expanded') === 'false') {
        await row.click();
        await wait(400);
      }
    }
    await code.openFile('task_api.pkb');
    await code.resize(SMALL);
    await code.command('Notifications: Clear All Notifications');
    await wait(500);
    await output.still(code, 'tree');
  } catch (error) {
    await output.still(code, 'when-it-failed').catch(() => undefined);
    throw error;
  } finally {
    await code.close();
  }
}
