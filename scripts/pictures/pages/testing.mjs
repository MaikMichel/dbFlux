// docs/site/tutorials/testing.md, step by step. The texts are those of the page: change both.
import { APP_PASSWORD, requireNewDatabase } from '../lib/database.mjs';
import { compile, createEditor, fillPanel, installProject, reloadWindow, terminalLine, unpackState } from '../lib/steps.mjs';
import { LARGE, openFolder, SMALL } from '../lib/vscode.mjs';

const TEST_SPEC = 'db/todo/tests/packages/test_task_api.pks';
const TEST_BODY = 'db/todo/tests/packages/test_task_api.pkb';
const API_BODY = 'db/todo/sources/packages/task_api.pkb';

const NEW_TEST_SPEC = `
  --%test(An empty title is refused)
  --%throws(-20002)
  procedure add_empty_title;

end test_task_api;`;

const NEW_TEST_BODY = `
  procedure add_empty_title is
  begin
    task_api.add_task('   ');
  end add_empty_title;

end test_task_api;`;

const INSERT = '    insert into tasks';
const CHECK = `    if trim(p_title) is null then
      raise_application_error(-20002, 'A task needs a title');
    end if;

`;

export default async function takePictures({ vscode, output, temp }) {
  requireNewDatabase();
  const folder = unpackState('testing', temp);

  const code = await openFolder(vscode, folder);
  const { window, wait } = code;
  const { open, replace } = createEditor(code, folder);

  const compileFile = async () => {
    await compile(code);
    await terminalLine(code, 'Successful');
    await wait(1000);
    await code.tidy();
  };
  const runTests = async summary => {
    await code.press('Control+Alt+KeyT');
    await code.enterPasswordIfAsked(APP_PASSWORD);
    await terminalLine(code, summary);
    await wait(2500);
  };
  const closeReport = async () => {
    await code.tidy();
    await code.command('View: Focus First Editor Group');
    await code.command('View: Close Editors in Other Groups');
  };

  try {
    // 2. Create the project
    await fillPanel(code);
    await code.panel.getByText('Save Configuration').click();
    await reloadWindow(code);

    // 3. Install the application
    await installProject(code);
    await code.tidy();

    // 4. Run the tests
    await open(TEST_SPEC);
    await runTests('2 tests, 0 failed');
    await output.still(code, 'passed');
    await closeReport();

    // 5. Write a test
    await open(TEST_SPEC);
    await replace('\nend test_task_api;', NEW_TEST_SPEC);
    await compileFile();
    await open(TEST_BODY);
    await replace('\nend test_task_api;', NEW_TEST_BODY);
    await compileFile();
    await runTests('3 tests, 1 failed');
    await code.command('View: Hide Panel');    // the reason is further down in the report
    await code.resize(LARGE);
    await output.still(code, 'failed');
    await code.resize(SMALL);
    await closeReport();

    // 6. Fix the package
    await open(API_BODY);
    await replace(INSERT, CHECK + INSERT);
    await compileFile();
    await open(TEST_BODY);
    await runTests('3 tests, 0 failed');
    await output.still(code, 'fixed');
    await closeReport();

    // 7. Code coverage
    await open(TEST_BODY);
    await code.press('Control+Alt+Shift+KeyT');
    await code.quickInput.waitFor();
    await wait(700);
    await output.still(code, 'choose-package', { height: 165 });
    await code.quickInput.getByText('task_api.pkb').click();
    await window.keyboard.press('Enter');
    await terminalLine(code, '>> done');
    await wait(2000);
    await code.command('View: Hide Panel');
    await code.resize(LARGE);
    const source = code.panel.locator('a.src_link:visible').first();
    await source.waitFor({ timeout: 15000 });    // the report loads its scripts from the internet
    await source.click();
    const missed = code.panel.locator('li.missed:visible').first();
    await missed.waitFor({ timeout: 15000 });
    await missed.evaluate(line => line.scrollIntoView({ block: 'center' }));
    await wait(1000);
    await output.still(code, 'coverage');
  } catch (error) {
    await output.still(code, 'when-it-failed').catch(() => undefined);
    throw error;
  } finally {
    await code.close();
  }
}
