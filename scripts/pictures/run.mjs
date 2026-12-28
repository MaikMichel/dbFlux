// Takes the pictures of the docs site and the README: CONTRIBUTING.md, "Pictures".
//
// usage: node run.mjs [--vsix <file>] [<page> ...]      without a page: all pages in pages/
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { buildVsix } from './lib/vsix.mjs';
import { installExtensions } from './lib/vscode.mjs';
import { createOutput } from './lib/output.mjs';

const here = import.meta.dirname;
const repo = path.resolve(here, '../..');
const known = fs.readdirSync(path.join(here, 'pages')).map(file => path.basename(file, '.mjs')).sort();

const { values, positionals } = parseArgs({ options: { vsix: { type: 'string' } }, allowPositionals: true });
const unknown = positionals.filter(page => !known.includes(page));
if (unknown.length > 0) {
  console.error(`Unknown page: ${unknown.join(', ')}. Known pages: ${known.join(', ')}`);
  process.exit(2);
}

// a short path: VS Code ends at once when its socket in the profile has more than about 100 characters, as below
// the macOS os.tmpdir(). The real path, because VS Code shows /private/tmp for a workspace in /tmp
const temp = fs.realpathSync(fs.mkdtempSync(path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', 'dbflux-')));
let failed = false;
try {
  const vsix = values.vsix ? path.resolve(values.vsix) : buildVsix(repo, temp);
  const vscode = await installExtensions(repo, temp, vsix);

  for (const page of positionals.length > 0 ? positionals : known) {
    const started = Date.now();
    const output = createOutput(repo, temp, page);
    try {
      const { default: takePictures } = await import(`./pages/${page}.mjs`);
      await takePictures({ vscode, output, temp });
      // only a complete run replaces the pictures in the repo
      const files = output.publish();
      console.log(`${page}: ${files.length} files in ${Math.round((Date.now() - started) / 1000)} s\n  ${files.join('\n  ')}`);
    } catch (error) {
      failed = true;
      console.error(`${page}: ${error.message}\n  Nothing was replaced. Pictures up to the error: ${output.keep()}`);
    }
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
