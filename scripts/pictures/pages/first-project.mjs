// docs/site/tutorials/first-project.md, step by step. The texts are those of the page: change both.
import fs from 'node:fs';
import path from 'node:path';

import { APP_PASSWORD, objectReady, requireNewDatabase } from '../lib/database.mjs';
import { compile, fillPanel, installProject, reloadWindow, terminalLine } from '../lib/steps.mjs';
import { LARGE, openFolder } from '../lib/vscode.mjs';

const TABLE = `create table tasks (
  id     number generated always as identity primary key,
  title  varchar2(200 char) not null,
  done   varchar2(1 char) default 'N' not null
);
`;

const SPEC = `create or replace package task_api is

  function open_tasks return number;

end task_api;
/
`;

const BODY_WITH_MISTAKE = `create or replace package body task_api is

  function open_tasks return number is
    l_count number;
  begin
    select count(*)
      into l_count
      from tasks
     where finished = 'N';

    return l_count;
  end open_tasks;

end task_api;
/
`;

export default async function takePictures({ vscode, output, temp }) {
  requireNewDatabase();
  const folder = path.join(temp, 'todo');
  fs.mkdirSync(folder);

  const code = await openFolder(vscode, folder);
  const { window, press, wait } = code;
  const button = name => window.getByRole('button', { name });

  const createObject = async (objectFolder, name, picture) => {
    await press('Control+Alt+KeyC');
    await code.quickInput.waitFor();
    await wait(500);
    await window.keyboard.type(objectFolder);
    await wait(700);
    if (picture) {
      await output.still(code, picture, { height: 165 });
    }
    await window.keyboard.press('Enter');
    await wait(500);
    await window.keyboard.type(name);
    await window.keyboard.press('Enter');
    await wait(2500);
    // the message about the snippet
    await code.command('Notifications: Clear All Notifications');
  };

  try {
    // 2. Create the project
    await fillPanel(code);
    await output.still(code, 'panel');
    await code.panel.getByText('Save Configuration').click();
    await button('Create folders and setup scripts').click({ timeout: 10000 });
    await button('Reload Window').waitFor({ timeout: 10000 });
    await code.resize(LARGE);
    await code.showSideBar(true);
    await wait(1000);
    await output.still(code, 'folders');
    await reloadWindow(code);

    // 3. Create the database user
    await installProject(code);
    await output.still(code, 'installed');
    await code.tidy();

    // 4. Create a table
    await createObject('db/todo/tables', 'tasks', 'create-object');
    await code.replaceText(TABLE);
    await compile(code);
    await code.enterPasswordIfAsked(APP_PASSWORD);
    await objectReady('TABLE', 'TASKS');
    await wait(2000);
    await output.still(code, 'table');
    await code.tidy();

    // 5. Create a package
    await createObject('db/todo/sources/packages', 'task_api');
    await code.replaceText(SPEC);
    await compile(code);
    await objectReady('PACKAGE', 'TASK_API');
    await wait(1500);
    await code.tidy();
    await press('Control+Alt+KeyO');
    await wait(1500);
    await code.command('Notifications: Clear All Notifications');
    await code.replaceText(BODY_WITH_MISTAKE);
    await press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home');
    await wait(500);

    // 5 and 6 as a video: the mistake, the jump to it, the fix
    await output.video(code, 'fix-error', { gif: 'images/screen-rec-vscode-compile-plsql.gif' }, async () => {
      await wait(1500);
      await compile(code);
      await objectReady('PACKAGE BODY', 'TASK_API', 'INVALID');
      const error = window.locator('.monaco-list-row', { hasText: 'ORA-00904' }).first();
      await error.waitFor({ timeout: 15000 });
      await wait(1500);
      await error.click();
      await wait(1500);
      await output.still(code, 'error', { height: 360 });

      // the mistake is the only "finished" in the file
      await window.locator('.view-line', { hasText: 'finished' }).getByText('finished').first().dblclick();
      await wait(500);
      await window.keyboard.type('done', { delay: 120 });
      await wait(700);
      await compile(code);
      await objectReady('PACKAGE BODY', 'TASK_API');
      await terminalLine(code, 'Package body created', 15000);
      await wait(1500);
      await output.still(code, 'fixed');
    });
  } catch (error) {
    await output.still(code, 'when-it-failed').catch(() => undefined);
    throw error;
  } finally {
    await code.close();
  }
}
