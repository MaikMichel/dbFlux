import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Packages the working tree, changes included, in a copy: the prepublish step deletes out/. */
export function buildVsix(repo, temp) {
  const copy = path.join(temp, 'source');
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: repo, encoding: 'utf8' })
    .split('\0').filter(file => file && fs.statSync(path.join(repo, file), { throwIfNoEntry: false })?.isFile());
  for (const file of files) {
    fs.cpSync(path.join(repo, file), path.join(copy, file));
  }

  console.log('Building the VSIX ...');
  const vsix = path.join(temp, 'dbflux.vsix');
  const run = (...args) => execFileSync('npx', ['--yes', ...args], { cwd: copy, stdio: ['ignore', 'pipe', 'inherit'] });
  // vsce fails on Node 26
  execFileSync('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: copy, stdio: ['ignore', 'pipe', 'inherit'] });
  run('-p', 'node@22', '-p', '@vscode/vsce@3', 'vsce', 'package', '--out', vsix);
  return vsix;
}
