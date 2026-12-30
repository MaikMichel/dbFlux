# Contributing to dbFlux

Development happens on `develop`; `main` holds the releases. Open your pull request against `develop`.

## Building

You need Node.js (CI uses the version in `.github/workflows/tests.yml`), bash and VS Code.

```bash
npm ci
npm run compile     # TypeScript to out/
npm run lint
```

Press **F5** in VS Code to start a second window with the extension.

## Running the tests

```bash
npm test            # compiles, lints and runs test levels A and B
```

The tests start their own VS Code with an empty workspace. They need no database and no Oracle client. On Linux without a display, run them with `xvfb-run -a npm test`.

There are three test levels (see `GLOSSARY.md`):

| Level | Checks | Where | Runs with |
|---|---|---|---|
| A | which script and settings a command hands over | `src/test/suite/a` | `npm test` |
| B | the scripts in `dist/shell`, against a fake SQL client and a fake rest_compile | `src/test/suite/b` | `npm test` |
| C | the same scripts against a real database and a real rest_compile | `test/c` | Docker, see [test/c/README.md](test/c/README.md) |

On GitHub, A and B run on every push to `develop`; all three levels must pass before a pull request can be merged into `main`. If you have write access, you can start level C for your branch:

```bash
gh workflow run level-c.yml --ref <branch> -f jobs=sqlnet-single,rest-oauth   # default: all jobs
```

### Changed snapshots

`test/snapshots` records what dbFlux hands to the scripts for each database command. A change there makes level A fail. If the change is intended, rewrite the snapshots and review the diff:

```bash
npm run test:update-snapshots
```

## Working on the docs site

The pages of <https://maikmichel.github.io/dbFlux/> are in `docs/site`, the configuration is `zensical.toml`. You need Python 3.11 or newer:

```bash
python3 -m venv .venv
.venv/bin/pip install -r docs/requirements.txt
python3 scripts/build-tutorial-zips.py      # the ZIPs of the tutorials, not in git
.venv/bin/zensical serve                    # http://localhost:8000, rebuilds on save
```

Before you push, run what the `docs` check runs on GitHub. It fails on broken links:

```bash
.venv/bin/zensical build --clean --strict
node scripts/check-docs-links.js            # links from the README and src/ into the site, and the navigation
node scripts/check-docs-reference.js        # commands, keys and settings in the reference and the README against package.json
```

The ZIPs with the starting states of the tutorials come from [`samples/todo`](samples/todo/README.md).

### How a page is written

[Your first project](docs/site/tutorials/first-project.md) is the pattern for tutorials, [Compile files and schemas](docs/site/guides/compile.md) the one for guides.

- **Tutorial:** numbered parts with numbered steps. Each part ends with a "You should see" box (`!!! success`) that names the result, with a picture where there is something to see in VS Code. Values to enter in a form are shown as a picture and as a table to copy from.
- **Guide:** one short section per task, no numbered parts, a picture only where it saves an explanation. The settings of the feature are a table at the end.
- **Commands** are bold with their full title, **dbFlux: Compile current File**; keys are written `++ctrl+alt+b++`. Settings, files and values are code.
- **Pictures** show dbFlux with the `todo` project in the theme Dark Modern: a window of 820 x 540 without the side bar, larger only where the panel or the folder tree matters, captured at double resolution. They go into `docs/site/images/<page>/`.
- **Movement** is a video (MP4) on the site, only where a picture can't show it. In the README it is a GIF.

### Pictures

A script does the steps of a page in a clean VS Code with dbFlux packaged from your working tree, against the real tutorial database, and takes the pictures. Run it before a release, when a pictured screen changes, and when you change the steps of a page. It does not run in CI.

You need `sqlplus`, `sql` (SQLcl), `ffmpeg`, `python3` and `unzip` in the `PATH`, Chrome for the pictures of the application, and a new tutorial database (`docker compose down` deletes the data of an existing one):

```bash
(cd docs/site/tutorials && docker compose down && docker compose up -d --wait)
cd scripts/pictures
npm install
node run.mjs                        # all pages, or name them: node run.mjs first-project
node run.mjs --vsix dbflux.vsix     # with a VSIX you already have
```

- A window opens and works on its own for about a minute per page. Leave the keyboard and the mouse alone; the script also uses the clipboard.
- The pictures in the repo are replaced only when the whole page worked. After an error the script names the folder with the pictures up to that point.
- Each page has a file in `scripts/pictures/pages/`, named like the page. It holds the texts the reader types, so change both together.
- Look at the diff of the pictures before you commit: pictures with a time in the terminal always change.
- The page `rest` downloads the install script of rest_compile from the dbFlow release dbFlux needs. To use another one, name the file: `INSTALL_SQL=<file> node run.mjs rest`.
- Tried on macOS only.

## Before you open a pull request

- Add a test at the cheapest level that can show the change is right.
- Add an entry to the `[Unreleased]` section of `CHANGELOG.md` when users notice the change.
- If users have to do something after the upgrade, describe it in `docs/site/migrating.md`.
