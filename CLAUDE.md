# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run compile          # Compile TypeScript → out/
npm run watch            # Incremental TS compilation (default dev task)
npm run lint             # ESLint on src/
npm run lint:fix         # Auto-fix lint issues
npm run test             # Run Mocha tests (requires compile first)
npm run pretest          # compile + lint (runs automatically before test)
npm run test:update-snapshots # Rewrite the environment snapshots in test/snapshots (review the diff)
npm run vscode:prepublish # Clean tsc build (deletes out/, then compile); vsce runs it before packaging
```

Press **F5** in VS Code to launch the extension host (uses the `watch` task automatically).

## Architecture

**dbFlux** is a VS Code extension for Oracle Database + APEX development. It works in two modes, detected at startup:

| Mode | Detection | Config storage |
|------|-----------|---------------|
| `dbFlux` | workspaceState has `dbFlux_mode` | VS Code `workspaceState` + `secrets` API |
| `dbFlow` | `build.env` present in workspace | `build.env` + `apply.env` files |

In both modes, the environment variables `REST_CLIENT_TOKEN`, `REST_OAUTH_BASIC_B64` and `REST_ALLOW_HTTP` win over the stored value, even when set but empty. The config panels never show or save a value that came from the environment.

`getDBFlowMode(context)` in `AbstractBashTaskProvider.ts` determines the mode. `getProjectInfos(context)` returns an `IProjectInfos` object populated from the correct source. The `inDbFlowProject` VS Code context key gates most commands.

### Task Provider Pattern

All functionality is exposed as VS Code tasks of type `dbFlux`. Each feature has a provider that extends `AbstractBashTaskProvider`, builds a `ShellExecution` pointing to a shell script in `dist/shell/`, and passes configuration as `DBFLOW_*` environment variables.

Every provider type is registered once at activation (`registerTaskProviders` in `src/provider/TaskProviders.ts`). A command never calls `tasks.registerTaskProvider`: it calls `run(...)` on the run request of its provider type (`src/stores/TaskRunRequest.ts`), which runs the task the request is named after. The provider takes the request in `provideTasks` and returns no task without one. Values that are read after the task ends (e.g. `TestTaskStore.selectedSchemas` for the test report) stay in their store.

Critical providers:
- `CompileTaskProvider` → `deploy.sh` or `rest_compile.sh` (PL/SQL compile / REST upload)
- `ExportTaskProvider` → `export_app.sh` (APEX export)
- `RestTaskProvider` → `export_rest.sh` (REST export)
- `TestTaskProvider` → `test.sh` (utPLSQL)
- `GenerateDBFlowProjectProvider` → `create_dbflow.sh` (project scaffolding)

### Schema / Connection Resolution

The active schema is inferred from the **file path** of the current editor document. Files under `db/_setup/` use the admin user. The connection user (`buildConnectionUser`) depends on the project mode:

- **SINGLE**: `DB_APP_USER` always wins. Any schema folder connects as plain `DB_APP_USER` (no proxy), and per-schema secrets are ignored; the password is always the app password.
- **MULTI / FLEX**: a file at `db/MYSCHEMA/...` connects as `DB_APP_USER[MYSCHEMA]` (proxy). If a secret `dbFlux_[SCHEMA]_PWD` exists, it connects directly as `MYSCHEMA` with that password (projects without a proxy user).

The password always belongs to the connecting user (`getPassword(projectInfos, connectionUser, …)`); never look it up by folder name, and never store a schema secret in `CompileTaskStore.appPwd`. In REST mode it is the Basic B64 of the OAuth client; token-only mode has no password and never prompts for one.

**Known breaking change:** older SINGLE projects that relied on a proxy (`DB_APP_USER` differs from the schema folder, e.g. `deploy_user[myschema]`) now connect as plain `DB_APP_USER`. This also applies to dbFlux projects without a stored `dbFlux_PROJECT_MODE` that are detected as SINGLE. This is intended; don't "fix" it.

**Missing project mode:** when no mode is stored (`dbFlux_PROJECT_MODE` / `PROJECT_MODE` in `build.env`), `inferProjectMode` detects it from the schema folders under `db/`: SINGLE if the only folder matches the APP schema, MULTI if three folders match the DATA/LOGIC/APP schemas, with no (readable) folder MULTI if three different DATA/LOGIC/APP schemas are configured, FLEX if two different ones are, else SINGLE; otherwise FLEX. A leading numeric segment (`010_data`) is ignored when matching folders, like in the connection user resolution. The detected mode is never saved automatically; the config panel shows a hint until the user saves it. Only the dbFlux panel deviates: for a project that isn't configured yet (no `dbFlux_mode`) with one schema folder it suggests SINGLE and fills in that folder as App Schema.

Connection modes:
- **SQLNET**: standard `user[schema]@tns` via `sqlplus`/`sqlcl`
- **REST**: calls to ORDS against dbFlow's rest_compile Client contract. Every request needs `REST_SQL_URL` and `REST_CLIENT_TOKEN`. OAuth (default) also needs `REST_OAUTH_TOKEN_URL` and `REST_OAUTH_BASIC_B64`; `REST_USES_OAUTH=FALSE` is token-only mode. `http://` URLs are refused unless `REST_ALLOW_HTTP=TRUE`; `REST_PROXY` is optional. Every command that starts a REST task calls `restServerReady` (`src/helper/RestApiUtils.ts`) first; it checks the settings and the minimum api_level (`src/helper/RestApiLevel.ts`)

### Project Structure Modes

- **SINGLE**: one schema (`projectName`), owns everything
- **MULTI**: three schemas (`projectName_data`, `_logic`, `_app`), proxy user `projectName_depl`
- **FLEX**: schemas are folder names under `db/`; `apex/`, `static/`, `rest/` also contain schema subfolders

### Stores (Singleton session state)

`src/stores/` holds singletons that cache state across task invocations: selected schemas and passwords. Passwords entered during a session are kept in `CompileTaskStore.appPwd` / `adminPwd` until explicitly reset via `dbFlux.resetPassword`.

`src/stores/TaskRunRequest.ts` is the exception: one run request per provider type, holding the arguments of a single task run, taken by the provider and dropped when the run ends (see Task Provider Pattern).

### Wizards

`src/wizards/` uses `MultiStepInput` (wrapping VS Code `createQuickPick`/`createInputBox`) for sequential input collection. Projects are not set up by a wizard: Initialize and Configure Project structure open a config panel (`src/ui/DBFluxConfigPanel.ts`, `src/ui/DBFlowConfigPanel.ts`). The dbFlux panel offers to create the folders and the setup scripts (users, workspace, `install.sql`) with the helpers in `InitializeProjectWizard.ts`; the dbFlow panel passes its values as `wiz_*` env vars to `create_dbflow.sh`.

### Configuration

`ConfigurationManager` reads `dbFlux.*` settings from VS Code settings. Shell scripts receive these as env vars. Key setting groups: SQL CLI (`sqlplus` vs `sqlcl`), warning handling, REST compile timeouts, custom trigger runs (regex → additional SQL files to run), and minification flags.

### Shell Scripts

Everything that runs as a task against the DB lives in `dist/shell/`. The one exception is a silent background check that is no task: the leftover proxy check (`src/helper/SingleProxyCheck.ts`) queries from TypeScript. TypeScript providers are thin wrappers that set up the environment and launch the correct script. The scripts ship in the VSIX as they are (they are not in `src/`).

## Key Files

| File | Purpose |
|------|---------|
| `src/extension.ts` | Activation, command registration (~60 commands), status bar |
| `src/provider/AbstractBashTaskProvider.ts` | `IProjectInfos`, connection logic, base task building |
| `src/provider/CompileTaskProvider.ts` | Most complex provider; handles both SQLNET and REST compile |
| `src/helper/ConfigurationManager.ts` | Typed accessors for all `dbFlux.*` settings |
| `src/helper/utilities.ts` | Path helpers, `getPassword()`, env file parsing |
| `src/wizards/InitializeProjectWizard.ts` | Folders and setup scripts of a new dbFlux project; defines `dbFolderDef` folder structure |

## Testing

Tests use Mocha (TDD) + `@vscode/test-electron`. Run them with `npm test`; they launch an isolated VS Code instance with an empty temp workspace open (`src/test/runTest.ts`). Test levels are defined in `GLOSSARY.md`; the level C split is recorded in `docs/adr/0001-level-c-runs-scripts-not-vscode.md`.

- `src/test/suite/a/`: level A, providers and commands inside the test host. Write the project into the temp workspace (`writeProjectFiles`) and clear it again (`clearTestWorkspace`).
- `src/test/suite/b/`: level B, `dist/shell` scripts run with bash against the fake SQL client (`createFakeSqlClient`) and the fake rest_compile (`startFakeRestCompile`).
- `src/test/helpers/`: shared helpers. `test/` at the repo root holds assets level C reads too: `test/snapshots/` (environment snapshots), `test/fakes/sqlcli/`, `test/fakes/rest_compile/`.
- `test/c/`: level C, bash, not part of `npm test`: `DBFLOW_HOME=<dbFlow checkout> test/c/run.sh <job>` runs the scripts in dbFlow's runner container against a real DB at the dbFlow ref in `test/dbflow.ref`. Its jobs use the schema names of the level A fixture projects, and its overlay is `test/fixtures/c/`. See `test/c/README.md`.
- Every database command gets one environment snapshot per connection mode: level A compares the provider's script and `DBFLOW_*` env with it (`assertEnvironmentSnapshot`), level B replays it (`runSnapshotScript`). A changed snapshot fails until it's rewritten with `npm run test:update-snapshots`.
- Static and plugin uploads also have an upload snapshot in `test/snapshots/upload/`: the SQL file dbFlux writes for them. Level A compares it (`assertUploadSnapshot`), level C runs it; `npm run test:update-snapshots` rewrites it.
- `src/test/suite/index.ts` runs level A before level B and skips compiled tests whose source is gone.

## Conventions

**Branches and commits:** main development happens on `develop`; `main` holds releases.
- On a feature branch or in a worktree: commit and push your work when a step is done, without asking.
- Never commit or push to `develop` or `main` on your own. Changes get there through a pull request (feature branch → `develop`).

Linting uses ESLint with `typescript-eslint` rules (`eslint.config.mjs`).

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`MaikMichel/dbFlux`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
