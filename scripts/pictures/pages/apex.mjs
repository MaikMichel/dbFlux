// docs/site/tutorials/apex.md, step by step. The texts are those of the page: change both.
import fs from 'node:fs';
import path from 'node:path';

import { openBrowser } from '../lib/browser.mjs';
import { APP_PASSWORD, requireNewDatabase } from '../lib/database.mjs';
import { compile, fillPanel, installProject, reloadWindow, terminalLine, unpackState } from '../lib/steps.mjs';
import { LARGE, openFolder, SMALL } from '../lib/vscode.mjs';

const APP_URL = 'http://localhost:8080/ords/f?p=100:1';

export default async function takePictures({ vscode, output, temp }) {
  requireNewDatabase();
  const folder = unpackState('apex', temp);

  const code = await openFolder(vscode, folder);
  const { window, wait } = code;
  let app;

  const replaceInFile = async (oldText, newText) => {
    const file = path.join(folder, code.current);
    const text = fs.readFileSync(file, 'utf8');
    if (text.split(oldText).length !== 2) {
      throw new Error(`${code.current}: "${oldText}" is not there exactly once`);
    }
    await code.replaceText(text.replace(oldText, newText));
  };
  const open = async file => {
    code.current = file;
    await code.openFile(file);
  };

  try {
    // 2. Create the project
    await fillPanel(code);
    await code.panel.getByText('Save Configuration').click();
    await reloadWindow(code);

    // 3. Install the application
    await installProject(code);
    app = await openBrowser(APP_URL, [820, 400]);
    await output.still(app, 'app-before');
    await code.tidy();

    // 4. Upload the files
    await open('static/f100/src/js/todo.js');
    await compile(code);
    await code.enterPasswordIfAsked(APP_PASSWORD);
    await terminalLine(code, 'Successful');
    await wait(1500);
    await output.still(code, 'upload');
    await code.tidy();
    await open('static/f100/src/css/todo.css');
    await compile(code);
    await terminalLine(code, 'todo.min.css');
    await terminalLine(code, 'Successful');
    await wait(1500);
    await app.reload();
    await output.still(app, 'app-after');
    await code.tidy();

    // 5. Change the file
    await open('static/f100/src/js/todo.js');
    await replaceInFile("' tasks open'", "' tasks to do'");
    await compile(code);
    // the terminal still shows the first upload, so the application has to tell
    for (let tries = 1; !(await app.window.locator('.todo-summary').innerText()).includes('tasks to do'); tries++) {
      if (tries > 20) {
        throw new Error('The changed JavaScript file does not reach the application');
      }
      await wait(1000);
      await app.reload();
    }
    await code.tidy();

    // 6. Export the application
    await code.press('Control+Alt+KeyE');
    await code.quickInput.waitFor();
    await wait(700);
    await output.still(code, 'choose-application', { height: 165 });
    await window.keyboard.type('f100');
    await window.keyboard.press('Enter');
    await terminalLine(code, 'done exporting Application 100');
    await wait(1500);
    await code.resize(LARGE);
    await code.showSideBar(true);
    await open('apex/f100/application/pages/page_00001.sql');
    await wait(1500);
    await output.still(code, 'exported');

    // 7. Install it again
    await code.resize(SMALL);
    await code.showSideBar(false);
    await code.tidy();
    await replaceInFile("p_plug_name=>'Tasks'", "p_plug_name=>'My tasks'");
    await code.press('Mod+KeyS');
    await open('apex/f100/install.sql');
    await compile(code);
    await code.quickInput.waitFor();
    await wait(700);
    await window.keyboard.press('Enter');
    await terminalLine(code, 'application/end_environment');
    await terminalLine(code, 'Successful');
    await wait(1500);
    await app.reload();
    await app.window.getByText('My tasks').waitFor({ timeout: 10000 });
    await output.still(app, 'app-reinstalled');
  } catch (error) {
    await output.still(code, 'when-it-failed').catch(() => undefined);
    throw error;
  } finally {
    await app?.close();
    await code.close();
  }
}
