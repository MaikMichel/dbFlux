import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath } from '@vscode/test-electron';
import { _electron } from 'playwright-core';

// fixed, so a new VS Code does not change every picture; raise them on purpose
const VSCODE_VERSION = '1.151.1';
const PLSQL_EXTENSION = 'xyz.plsql-language@1.8.2';

const SETTINGS = {
  'workbench.colorTheme': 'Dark Modern',
  'workbench.reduceMotion': 'on',
  'workbench.startupEditor': 'none',
  'workbench.tips.enabled': false,
  'workbench.layoutControl.enabled': false,
  'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'workbench.accounts.experimental.showEntitlements': false,
  'workbench.notifications.position': 'bottom-right',
  'window.title': '${rootName}',
  'window.commandCenter': false,
  'editor.minimap.enabled': false,
  'editor.fontFamily': 'Menlo',
  'editor.fontSize': 13,
  'editor.cursorBlinking': 'solid',
  'terminal.integrated.fontSize': 12,
  // the terminal as text and not on a canvas, so the pages can wait for a line in it
  'terminal.integrated.gpuAcceleration': 'off',
  'terminal.integrated.cursorBlinking': false,
  'terminal.integrated.shellIntegration.decorationsEnabled': 'never',
  // the save dialog of VS Code, a native one can't be operated
  'files.simpleDialog.enable': true,
  'explorer.compactFolders': false,
  'breadcrumbs.enabled': false,
  'chat.disableAIFeatures': true,
  'git.enabled': false,
  'git.openRepositoryInParentFolders': 'never',
  'security.workspace.trust.enabled': false,
  'telemetry.telemetryLevel': 'off',
  'update.mode': 'none',
  'extensions.autoUpdate': false,
  'extensions.autoCheckUpdates': false,
  'extensions.ignoreRecommendations': true,
};

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

export const SMALL = [820, 540];
export const PANEL = [820, 700];
export const REST_PANEL = [820, 800];
export const LARGE = [1100, 700];

/** A VS Code of its own with dbFlux from the VSIX: a development extension shows a test host title and theme. */
export async function installExtensions(repo, temp, vsix) {
  const executable = await downloadAndUnzipVSCode({ version: VSCODE_VERSION, cachePath: path.join(repo, '.vscode-test') });
  const extensions = path.join(temp, 'extensions');
  const [cli] = resolveCliArgsFromVSCodeExecutablePath(executable);
  for (const extension of [PLSQL_EXTENSION, vsix]) {
    execFileSync(cli, ['--install-extension', extension, `--extensions-dir=${extensions}`, `--user-data-dir=${path.join(temp, 'install')}`],
      { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  // test-electron still names the macOS executable Electron, newer versions of VS Code call it Code
  const renamed = path.join(path.dirname(executable), 'Code');
  return { executable: fs.existsSync(executable) ? executable : renamed, extensions, temp };
}

/** Opens the folder in a clean profile and returns what the pages need to work with it. */
export async function openFolder(vscode, folder, size = LARGE) {
  const profile = fs.mkdtempSync(path.join(vscode.temp, 'profile-'));
  fs.mkdirSync(path.join(profile, 'User'));
  fs.writeFileSync(path.join(profile, 'User', 'settings.json'), JSON.stringify(SETTINGS));

  // no variable of the calling VS Code or shell may reach the pictures: not the language either
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !/^(VSCODE|ELECTRON|CLAUDE|DBFLOW|DBFLUX|REST_)|^(NLS_LANG|LANG|LC_ALL)$/.test(name)));
  const app = await _electron.launch({
    executablePath: vscode.executable,
    env,
    timeout: 60000,
    // secrets in memory: the keychain of the computer is not touched
    args: [folder, `--user-data-dir=${profile}`, `--extensions-dir=${vscode.extensions}`,
      '--skip-welcome', '--skip-release-notes', '--use-inmemory-secretstorage'],
  });
  const window = await app.firstWindow();
  await window.waitForSelector('.monaco-workbench', { timeout: 60000 });

  const press = keys => window.keyboard.press(keys.replace('Mod', MOD));
  const wait = ms => window.waitForTimeout(ms);
  const quickInput = window.locator('.quick-input-widget:visible');
  const passwordInput = window.locator('.quick-input-widget input[type=password]');

  const code = {
    window, press, wait, quickInput,
    /** the page inside the configuration panel */
    panel: window.frameLocator('iframe.webview.ready').frameLocator('#active-frame'),

    async resize(newSize) {
      await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setContentSize(width, height), newSize);
      await wait(800);
    },
    async command(title) {
      await press('Mod+Shift+KeyP');
      await quickInput.waitFor();
      await window.keyboard.type(title);
      await wait(700);
      await window.keyboard.press('Enter');
      await wait(700);
    },
    async openFile(name) {
      await press('Mod+KeyP');
      await quickInput.waitFor();
      await window.keyboard.type(name);
      await wait(1000);
      await window.keyboard.press('Enter');
      await wait(1000);
    },
    /** Replaces the text of the active editor. Pasted, because typing would trigger completions and closing brackets. */
    async replaceText(text) {
      await press('Mod+KeyA');
      await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text);
      await press('Mod+KeyV');
      await wait(500);
    },
    async showSideBar(visible) {
      if (await window.locator('.explorer-viewlet').isVisible() !== visible) {
        await code.command(visible ? 'View: Show Explorer' : 'View: Toggle Primary Side Bar Visibility');
      }
    },
    /** Closes the messages and the panel, for a clean start of the next step. */
    async tidy() {
      await code.command('Notifications: Clear All Notifications');
      await code.command('View: Hide Panel');
    },
    async enterPassword(password) {
      await passwordInput.waitFor({ timeout: 8000 });
      await window.keyboard.type(password);
      await window.keyboard.press('Enter');
    },
    /** dbFlux asks again after a reload, because the secrets are only in memory. */
    async enterPasswordIfAsked(password) {
      const asked = await passwordInput.waitFor({ timeout: 4000 }).then(() => true, () => false);
      if (asked) {
        await code.enterPassword(password);
      }
    },
    async close() {
      await app.close().catch(() => undefined);
    },
  };

  await code.resize(size);
  await wait(4000);
  return code;
}
