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
.venv/bin/zensical serve                    # http://localhost:8000, rebuilds on save
```

Before you push, run what the `docs` check runs on GitHub. It fails on broken links:

```bash
.venv/bin/zensical build --clean --strict
node scripts/check-docs-links.js            # links from the README and src/ into the site, and the navigation
```

## Before you open a pull request

- Add a test at the cheapest level that can show the change is right.
- Add an entry to the `[Unreleased]` section of `CHANGELOG.md` when users notice the change.
- If users have to do something after the upgrade, describe it in `docs/site/migrating.md`.
