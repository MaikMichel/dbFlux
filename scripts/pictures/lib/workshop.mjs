// The steps in SQL Workshop of APEX, in a browser from openBrowser
const PAUSE_MS = 1500;    // APEX loses what is typed before its scripts are ready

/** Signs in as wsadmin. The first time, APEX asks for a new password. */
export async function signIn({ window }, newPassword) {
  await window.waitForTimeout(PAUSE_MS);
  await window.getByLabel('Workspace').first().fill('todo');
  await window.getByLabel('Username').first().fill('wsadmin');
  await window.locator('input[type=password]').fill('wsadmin');
  await window.getByRole('button', { name: 'Sign In' }).click();
  await window.getByLabel('New Password').fill(newPassword);
  await window.waitForTimeout(PAUSE_MS);
  await window.getByLabel('Confirm Password').fill(newPassword);
  await window.getByRole('button', { name: 'Change Password' }).click();
  await window.getByRole('link', { name: 'SQL Workshop' }).first().waitFor();
}

async function openTool({ window }, name) {
  await window.getByRole('link', { name: 'SQL Workshop' }).first().click();
  await window.getByRole('link', { name }).first().click();
  await window.waitForLoadState('networkidle');
  await window.waitForTimeout(PAUSE_MS);
}

/** Runs one statement in SQL Commands and waits for a text in the result. */
export async function runCommand(browser, sql, result) {
  const { window } = browser;
  await openTool(browser, 'SQL Commands');
  await window.locator('.monaco-editor').first().click();
  await window.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await window.keyboard.insertText(sql);
  await window.getByRole('button', { name: 'Run', exact: true }).click();
  await window.getByText(result).first().waitFor();
}

/** Uploads a script, runs it, and opens the detail view without the statements. */
export async function runScript(browser, file) {
  const { window } = browser;
  await openTool(browser, 'SQL Scripts');
  await window.getByRole('button', { name: 'Upload' }).click();
  const dialog = window.frameLocator('iframe[src*="upload-script"]');
  await dialog.getByRole('button', { name: 'Upload' }).waitFor();
  await window.waitForTimeout(PAUSE_MS);
  await dialog.locator('input[type=file]').setInputFiles(file);
  await window.waitForTimeout(PAUSE_MS);
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await window.getByRole('link', { name: 'Run', exact: true }).click();
  await window.waitForURL(/script-run/);
  await window.waitForTimeout(PAUSE_MS);
  await window.getByRole('button', { name: 'Run' }).last().click();
  await window.waitForURL(/\/results/);
  for (let tries = 1; !await window.getByText('Complete', { exact: true }).count(); tries++) {
    if (tries > 30) {
      throw new Error('The script does not finish in SQL Workshop');
    }
    await window.waitForTimeout(1000);
    await window.reload();
  }
  // the old page fades out, and it may have been scrolled
  await window.waitForLoadState('networkidle');
  await window.waitForTimeout(PAUSE_MS);
  await window.evaluate(() => window.scrollTo(0, 0));
}

/** Switches the results to the output of the script, and returns its NAME="value" lines. */
export async function showOutput({ window }) {
  for (const option of ['Detail', 'Statement']) {
    await window.getByText(option, { exact: true }).first().click();    // the label: it covers the input
    await window.getByRole('button', { name: 'Go' }).click();
    await window.waitForTimeout(PAUSE_MS);
    await window.waitForLoadState('networkidle');
  }
  const text = await window.locator('body').innerText();
  return Object.fromEntries([...text.matchAll(/^(REST_\w+)="?([^"\n]*)"?$/gm)].map(([, name, value]) => [name, value]));
}
