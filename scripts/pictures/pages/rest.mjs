// docs/site/tutorials/rest.md, step by step. The texts are those of the page: change both.
//
// The guide in dbFlux downloads install.sql from the dbFlow release. To run the page with another one, for example
// before that release is out, name the file in INSTALL_SQL.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { openBrowser } from '../lib/browser.mjs';
import { objectReady, requireNewDatabase, SYS_PASSWORD, TNS } from '../lib/database.mjs';
import { compile, createEditor, fillRestPanel, reloadWindow, terminalLine, unpackState } from '../lib/steps.mjs';
import { LARGE, openFolder, SMALL } from '../lib/vscode.mjs';
import { runCommand, runScript, showOutput, signIn } from '../lib/workshop.mjs';

const WEB_PASSWORD = 'Todo_Web_26';
const SPEC = 'db/todo/sources/packages/task_api.pks';
const BODY = 'db/todo/sources/packages/task_api.pkb';

const ADD_TASK_SPEC = `  procedure add_task(p_title in tasks.title%type);

end task_api;`;
const addTaskBody = column => `  procedure add_task(p_title in tasks.title%type) is
  begin
    insert into tasks (${column}) values (trim(p_title));
  end add_task;

end task_api;`;

async function saveInstallScript(code, folder) {
  const target = path.join(folder, 'install.sql');
  await code.command('dbFlux: Show REST Compile Installation Guide');
  await code.resize(LARGE);
  const save = code.panel.getByRole('button', { name: 'Save install.sql' });
  await save.waitFor({ timeout: 15000 });
  if (process.env.INSTALL_SQL) {
    fs.copyFileSync(process.env.INSTALL_SQL, target);
    return target;
  }
  await save.click();
  await code.quickInput.waitFor();    // the simple dialog of VS Code already names the file in the project folder
  await code.wait(700);
  await code.window.keyboard.press('Enter');
  const result = code.window.locator('.notification-list-item', { hasText: /Script saved to|Could not save/ }).first();
  await result.waitFor({ timeout: 60000 });
  if (!fs.existsSync(target)) {
    throw new Error(await result.innerText());
  }
  return target;
}

export default async function takePictures({ vscode, output, temp }) {
  requireNewDatabase();
  const folder = unpackState('rest', temp);

  // 2. Create the schema
  const sqlplus = spawnSync('sqlplus', [`sys/${SYS_PASSWORD}@${TNS}`, 'as', 'sysdba', '@db/_setup/install.sql'],
    { cwd: folder, input: 'exit\n', encoding: 'utf8', timeout: 60000 });
  if (!sqlplus.stdout.includes('Package body created.') || sqlplus.stdout.includes('ORA-')) {
    throw new Error(`install.sql failed:\n${sqlplus.stdout}`);
  }

  const code = await openFolder(vscode, folder);
  const { window, wait } = code;
  const { open, replace } = createEditor(code, folder);
  let workshop;

  try {
    // 3. Install rest_compile
    await code.showSideBar(false);
    const script = await saveInstallScript(code, folder);
    await code.command('View: Close All Editors');
    await code.command('Notifications: Clear All Notifications');

    workshop = await openBrowser('http://localhost:8080/ords/apex', [1000, 480]);
    workshop.window.setDefaultTimeout(20000);
    await signIn(workshop, WEB_PASSWORD);
    await runCommand(workshop, 'begin\n  ords.enable_schema;\n  commit;\nend;', 'Statement processed.');
    await runScript(workshop, script);
    await output.still(workshop, 'installed');
    const values = await showOutput(workshop);
    for (const name of ['REST_SQL_URL', 'REST_OAUTH_TOKEN_URL', 'REST_OAUTH_BASIC_B64', 'REST_CLIENT_TOKEN']) {
      if (!values[name]) {
        throw new Error(`The script did not print ${name}`);
      }
    }
    // shortened in the picture, so nobody types them from there
    await workshop.window.evaluate(secrets => {
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        for (const secret of secrets) {
          texts.currentNode.data = texts.currentNode.data.replaceAll(secret, `${secret.slice(0, 12)}...`);
        }
      }
    }, [values.REST_OAUTH_BASIC_B64, values.REST_CLIENT_TOKEN]);
    await workshop.window.mouse.move(600, 300);
    await workshop.window.mouse.wheel(0, 2000);
    await wait(500);
    await workshop.window.mouse.wheel(0, -80);
    await wait(800);
    await output.still(workshop, 'values', { height: 200 });
    fs.rmSync(script);

    // 4. Create the project
    await fillRestPanel(code, values);
    await code.panel.getByRole('button', { name: 'Test Connection' }).click();
    await code.panel.getByText('REST API reachable').waitFor({ timeout: 30000 });
    await code.command('Notifications: Clear All Notifications');
    await output.still(code, 'panel');
    await code.panel.getByText('Save Configuration').click();
    await reloadWindow(code);
    // only here: the secrets are in memory (see lib/vscode.mjs) and gone after the reload, readers keep them
    await fillRestPanel(code, values);
    await code.panel.getByText('Save Configuration').click();
    await window.getByRole('button', { name: 'Reload Window' }).waitFor({ timeout: 10000 });
    await code.command('View: Close All Editors');
    await code.command('Notifications: Clear All Notifications');
    await code.resize(SMALL);

    // 5. Add a procedure
    await open(SPEC);
    await replace('end task_api;', ADD_TASK_SPEC);
    await compile(code);
    await terminalLine(code, 'Successful');
    await objectReady('PACKAGE', 'TASK_API');
    await wait(1500);
    await output.still(code, 'compiled');
    await code.tidy();
    await open(BODY);
    await replace('end task_api;', addTaskBody('name'));
    await compile(code);
    const error = window.locator('.monaco-list-row', { hasText: 'ORA-00904' }).first();
    await error.waitFor({ timeout: 20000 });
    await objectReady('PACKAGE BODY', 'TASK_API', 'INVALID');
    await error.click();
    await wait(1500);
    await output.still(code, 'error');
    await window.locator('.view-line', { hasText: 'insert into' }).getByText('name', { exact: true }).dblclick();
    await wait(500);
    await window.keyboard.type('title');
    await compile(code);
    await objectReady('PACKAGE BODY', 'TASK_API');
    await wait(1500);

    // 6. Look at the result
    await runCommand(workshop, "begin\n  task_api.add_task('Compile over REST');\n  commit;\nend;", 'Statement processed.');
    await runCommand(workshop, 'select * from tasks', 'Compile over REST');
    await wait(1000);
    await output.still(workshop, 'result');
  } catch (error) {
    await output.still(code, 'when-it-failed').catch(() => undefined);
    if (workshop) {
      await output.still(workshop, 'when-it-failed-browser').catch(() => undefined);
    }
    throw error;
  } finally {
    await workshop?.close();
    await code.close();
  }
}
