// Steps that more than one tutorial has
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { APP_PASSWORD, SYS_PASSWORD, TNS } from './database.mjs';
import { PANEL, REST_PANEL, SMALL } from './vscode.mjs';

const PANEL_VALUES = {
  projectName: 'todo', dbTns: TNS, dbAppUser: 'todo', dbAppPwd: APP_PASSWORD, dbAdminUser: 'sys', workspace: 'todo', appSchema: 'todo',
};

const repo = path.resolve(import.meta.dirname, '../../..');

/** Builds the ZIPs of the tutorials and unpacks one. Returns the project folder. */
export function unpackState(state, temp) {
  execFileSync('python3', [path.join(repo, 'scripts/build-tutorial-zips.py')]);
  execFileSync('unzip', ['-q', '-o', path.join(repo, `docs/site/tutorials/todo-${state}.zip`), '-d', temp]);
  return path.join(temp, 'todo');
}

/** Opens files of the project, and changes a text in the one opened last. */
export function createEditor(code, folder) {
  let current;
  return {
    async open(file) {
      current = file;
      await code.openFile(file);
    },
    async replace(oldText, newText) {
      const text = fs.readFileSync(path.join(folder, current), 'utf8');
      if (text.split(oldText).length !== 2) {
        throw new Error(`${current}: "${oldText}" is not there exactly once`);
      }
      await code.replaceText(text.replace(oldText, () => newText));
    },
  };
}

export const compile = code => code.press('Control+Alt+KeyB');

/** Waits for a text in the visible terminal. */
export const terminalLine = (code, text, timeout = 60000) => code.window
  .locator('.terminal-wrapper.active .xterm-rows').filter({ hasText: text }).first().waitFor({ timeout });

/** Opens the configuration panel and fills it in. */
export async function fillPanel(code) {
  await code.showSideBar(false);
  await code.command('dbFlux: Initialize Project structure (dbFlux)');
  await code.resize(PANEL);
  for (const [field, value] of Object.entries(PANEL_VALUES)) {
    await code.panel.locator(`#${field}`).fill(value, { timeout: 15000 });
  }
  await code.wait(500);
}

/** The same panel for a REST connection, with the values the install script of rest_compile printed. */
export async function fillRestPanel(code, printed) {
  await code.showSideBar(false);
  await code.command('dbFlux: Initialize Project structure (dbFlux)');
  await code.resize(REST_PANEL);
  const { panel } = code;
  await panel.locator('#connMode').selectOption('REST', { timeout: 15000 });
  const fields = {
    projectName: 'todo', restSqlUrl: printed.REST_SQL_URL, restOauthTokenUrl: printed.REST_OAUTH_TOKEN_URL, restWorkspace: 'todo',
    restAppSchema: 'todo', restOauthBasicB64: printed.REST_OAUTH_BASIC_B64, restClientToken: printed.REST_CLIENT_TOKEN,
  };
  for (const [field, value] of Object.entries(fields)) {
    await panel.locator(`#${field}`).fill(value);
  }
  await panel.locator('#restAllowHttp').check();
  await code.wait(500);
}

/** Clicks Reload Window in the message of the panel, and leaves a small, empty window. */
export async function reloadWindow(code) {
  await code.window.getByRole('button', { name: 'Reload Window' }).click({ timeout: 10000 });
  await code.wait(1500);
  await code.window.locator('.statusbar-item', { hasText: 'dbFlux' }).first().waitFor({ timeout: 30000 });
  await code.wait(1500);
  await code.command('View: Close All Editors');
  await code.command('Notifications: Clear All Notifications');
  await code.resize(SMALL);
  await code.showSideBar(false);
}

/** Runs db/_setup/install.sql as sys. */
export async function installProject(code) {
  await code.openFile('db/_setup/install.sql');
  await compile(code);
  await code.enterPassword(SYS_PASSWORD);
  await terminalLine(code, 'Successful');
  await code.wait(1000);
}
