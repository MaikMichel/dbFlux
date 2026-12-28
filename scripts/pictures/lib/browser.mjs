import { chromium } from 'playwright-core';

/** The installed Chrome with a new profile. The result can be passed to output.still like a VS Code. */
export async function openBrowser(url, [width, height]) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const window = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  await window.goto(url, { waitUntil: 'networkidle' });
  return {
    window,
    reload: () => window.reload({ waitUntil: 'networkidle' }),
    close: () => browser.close(),
  };
}
