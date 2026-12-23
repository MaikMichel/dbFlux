# Repository Guidelines

## Project Structure & Module Organization

dbFlux is a TypeScript VS Code extension for Oracle Database and APEX workflows. Activation and command registration live in `src/extension.ts`. Feature code is split across `src/provider`, `src/wizards`, `src/stores`, `src/helper`, `src/templaters`, and `src/ui`. Tests are in `src/test/suite/a` (level A) and `src/test/suite/b` (level B) with helpers in `src/test/helpers`, and compile to `out/test`; test assets (environment snapshots, fakes) are in `test/`. Runtime shell, SQL, and HTML assets are in `dist`; snippets are in `snippets/snippets.json`; docs and screenshots are in `README.md`, `CHANGELOG.md`, and `images`.

## Architecture Notes

Most functionality is exposed as VS Code tasks of type `dbFlux`. Providers extend `AbstractBashTaskProvider`, call scripts in `dist/shell`, and pass `DBFLOW_*` environment variables. Project mode is resolved at startup: `dbFlux` uses VS Code `workspaceState` and `secrets`; `dbFlow` is detected from `build.env`. Schema resolution is path-sensitive: `db/_setup` uses the admin user, while `db/<schema>/...` targets that schema.

Connection users depend on the project mode (`buildConnectionUser`). In SINGLE mode `DB_APP_USER` always wins: every schema folder connects as plain `DB_APP_USER` without a proxy, and per-schema secrets are ignored. In MULTI and FLEX mode a schema folder connects as `DB_APP_USER[schema]`, or directly as `schema` when a `dbFlux_[SCHEMA]_PWD` secret exists. Always look up the password for the connecting user, not the folder name. Known breaking change: older SINGLE projects that relied on a proxy (for example `deploy_user[myschema]`) now connect as plain `DB_APP_USER`, including dbFlux projects without a stored mode that are detected as SINGLE. This is intended.

When no project mode is stored, `inferProjectMode` detects it from the schema folders under `db/` (one folder matching the APP schema = SINGLE, three folders matching DATA/LOGIC/APP = MULTI, no readable folder = SINGLE, otherwise FLEX). The detected mode is not saved automatically.

## Build, Test, and Development Commands

- `npm install`: install dependencies from `package-lock.json`.
- `npm run compile` / `npm run watch`: compile TypeScript into `out`; F5 uses the watch task for the extension host.
- `npm run esbuild` / `npm run esbuild-watch`: dev-only bundle of `src/extension.ts` (`out/main.js`); the extension and the VSIX don't use it.
- `npm run lint` / `npm run lint:fix`: check or auto-fix ESLint issues in `src`.
- `npm test`: run `pretest` first, then VS Code extension tests via `out/test/runTest.js`.
- `npm run test:update-snapshots`: rewrite the environment snapshots in `test/snapshots` after an intended change; review the diff.
- `npm run vscode:prepublish`: clean `tsc` build (deletes `out/`, then compiles); `vsce package` runs it.

## Coding Style & Naming Conventions

Use TypeScript with `strict` compiler settings and CommonJS output. Follow the existing tab-indented style and preserve nearby formatting. Name classes and providers in PascalCase, for example `CompileTaskProvider`; use camelCase for variables, functions, and methods. Keep command IDs under `dbFlux` or `dbflux`. ESLint is in `eslint.config.mjs`; unused variables are errors unless arguments start with `_`.

## Testing Guidelines

Tests use Mocha with the TDD interface, Node `assert`, and `@vscode/test-electron`. Add tests with the `*.test.ts` suffix under `src/test/suite/a` (providers and commands in the test host, which opens an empty temp workspace) or `src/test/suite/b` (`dist/shell` scripts against the fake SQL client and fake rest_compile). Every database command gets an environment snapshot per connection mode that level A asserts and level B replays; see `GLOSSARY.md` and `docs/adr/0001-level-c-runs-scripts-not-vscode.md`. Prefer focused tests around providers, helpers, and command behavior. Run `npm test` before a pull request.

## Commit & Pull Request Guidelines

Recent history follows short Conventional Commit-style subjects such as `feat(rest): ...`, `fix(shell): ...`, and `refactor: ...`. Use an imperative summary and add a scope when helpful. Main development happens on `develop`. On a feature branch or in a worktree, commit and push your work when a step is done; never commit or push to `develop` or `main` directly, open a pull request against `develop` instead. Pull requests should describe the change, list verification commands, link issues, and include screenshots for UI, wizard, or tree view changes.

## Security & Configuration Tips

Do not commit Oracle credentials, generated environment files with secrets, local VS Code state, or a leftover `user.dbFlux.config.json` (written by dbFlux before 6.0.0). Connection secrets may live in the VS Code secrets API, including keys like `dbFlux_[SCHEMA]_PWD`. Treat `dist/shell` and `dist/templates` changes carefully because they affect generated behavior and database execution paths.
