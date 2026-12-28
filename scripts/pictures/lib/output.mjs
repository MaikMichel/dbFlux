import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FRAME_MS = 120;
const LAST_FRAME_S = 2;

/** Collects the pictures of a page, and moves them into the repo when the page is complete. */
export function createOutput(repo, temp, page) {
  const staging = path.join(temp, 'output', page);
  fs.mkdirSync(staging, { recursive: true });
  const files = [];    // [file in staging, file in the repo]

  const add = (name, target) => {
    const file = path.join(staging, name);
    files.push([file, target ?? path.join('docs/site/images', page, name)]);
    return file;
  };

  return {
    /** docs/site/images/<page>/<name>.png; height cuts the picture off below, in pixels of the window */
    async still(code, name, { height } = {}) {
      const { width } = await code.window.evaluate(() => ({ width: window.innerWidth }));
      await code.window.screenshot({ path: add(`${name}.png`), ...(height && { clip: { x: 0, y: 0, width, height } }) });
    },

    /** Records the window while action runs: <name>.mp4 for the site, and a GIF when a target for it is given. */
    async video(code, name, { gif } = {}, action) {
      const folder = path.join(temp, `frames-${page}-${name}`);
      fs.mkdirSync(folder);
      const frames = [];
      let recording = true;
      const recorder = (async () => {
        while (recording) {
          const at = Date.now();
          const file = path.join(folder, `${String(frames.length).padStart(4, '0')}.png`);
          await code.window.screenshot({ path: file });
          frames.push({ file, at });
          await code.wait(Math.max(0, FRAME_MS - (Date.now() - at)));
        }
      })();
      try {
        await action();
      } finally {
        recording = false;
        await recorder;
      }

      const line = ({ file }) => `file '${file}'`;
      const list = path.join(folder, 'frames.txt');
      fs.writeFileSync(list, [
        ...frames.flatMap((frame, i) => [line(frame), `duration ${i + 1 < frames.length ? (frames[i + 1].at - frame.at) / 1000 : LAST_FRAME_S}`]),
        line(frames.at(-1)),    // the concat format ignores the duration of the last entry
      ].join('\n'));
      const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, ...args], { stdio: 'inherit' });
      ffmpeg('-vf', 'fps=10,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', add(`${name}.mp4`));
      if (gif) {
        ffmpeg('-vf', 'fps=8,scale=820:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none', '-loop', '0', add(`${name}.gif`, gif));
      }
    },

    publish() {
      for (const [file, target] of files) {
        fs.mkdirSync(path.dirname(path.join(repo, target)), { recursive: true });
        fs.copyFileSync(file, path.join(repo, target));
      }
      return files.map(([, target]) => target);
    },

    /** After an error: the pictures so far, outside the folder that is deleted at the end. */
    keep() {
      const kept = fs.mkdtempSync(path.join(os.tmpdir(), `dbflux-pictures-${page}-failed-`));
      fs.cpSync(staging, kept, { recursive: true });
      return kept;
    },
  };
}
