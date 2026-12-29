# Migrating

## Upgrading to 6.0.0

This applies when you upgrade from any 5.x. Go through the points that affect you.

| Check | Affects you if |
|---|---|
| [1. VS Code version](#1-vs-code-1120-or-newer) | your VS Code is older than 1.120 |
| [2. SINGLE connections](#2-single-always-connects-as-db_app_user) | your project mode is `SINGLE` and `DB_APP_USER` is not the schema itself |
| [3. REST mode](#3-rest-mode-needs-dbflow-400s-rest_compile) | you use `CONN_MODE=REST` |
| [4. xcl projects](#4-xcl-projects-are-no-longer-detected) | your project has only `xcl.yml` / `.xcl/env.yml` |
| [5. Tasks that fail now](#5-tasks-fail-where-they-used-to-stay-green) | always |
| [6. New dbFlux projects](#6-initialize-project-opens-a-configuration-panel) | you create projects without dbFlow |
| [Also check](#also-check) | always |

If you also upgrade dbFlow, read its [Upgrading to 4.0.0](https://github.com/MaikMichel/dbFlow/blob/4.0.0/docs/migrating.md#upgrading-to-400) too.

### 1. VS Code 1.120 or newer

- **What changed:** dbFlux 6.0.0 needs VS Code 1.120.0. An older VS Code stays on dbFlux 5.x.
- **What to do:** update VS Code.

### 2. SINGLE always connects as `DB_APP_USER`

- **What changed:** in SINGLE mode the folder under `db/` is only a label. dbFlux connects as `DB_APP_USER`, never by proxy, and ignores passwords stored with "Set Schema Password". dbFlow 4.0.0 uses the same rule.
- **Who is affected:** SINGLE projects whose `DB_APP_USER` is a separate deployment user that connected through to the schema, e.g. `deploy_user[myschema]`. Objects would now be created in the schema of the deployment user. This includes dbFlux projects without a stored project mode that are [detected](reference/projects.md#project-mode-detection) as SINGLE.
- **What to do:** set `DB_APP_USER` to the schema owner and use its password, or switch the project to MULTI (or FLEX) to keep the proxy. dbFlux warns once per session when it finds such a leftover proxy grant; it still compiles.

### 3. REST mode needs dbFlow 4.0.0's rest_compile

- **What changed:** dbFlux follows the rest_compile client contract of dbFlow 4.0.0. Every REST command, compiling a single file included, checks for `api_level` 4 or higher first.
- **Who is affected:** every project with `CONN_MODE=REST`.
- **What to do:**
  1. Upgrade the server: run the install script of dbFlow 4.0.0 again. In a dbFlow project, update the `.dbFlow` submodule and run `.dbFlow/setup.sh --refresh-rest-setup` first. `dbFlux: Show REST Compile Installation Guide` shows the steps. The upgrade empties the `rest_compile_logs` table.
  2. Set `REST_CLIENT_TOKEN` in `apply.env`, in the configuration panel or in the environment. The install script prints it once, when it creates the token. If you lost it, `exec rest_compile.rotate_client_token` creates a new one.
  3. Use `https://` URLs. `http://` is refused unless you set `REST_ALLOW_HTTP=TRUE`, because the credentials would be sent unencrypted.

### 4. xcl projects are no longer detected

- **What changed:** projects configured only with `xcl.yml` / `.xcl/env.yml` are not recognized any more.
- **What to do:** migrate them to dbFlow (`build.env` and `apply.env`), or run `dbFlux: Initialize Project structure (dbFlux)` in the project. Existing folders are left as they are.

### 5. Tasks fail where they used to stay green

These tasks reported success although something had gone wrong. They now fail, so a task that turns red after the upgrade probably had the same problem before.

| Command | Now fails when |
|---|---|
| Execute utPLSQL tests, Execute utPLSQL test with current Package | a test fails or ends with an error, or the tests did not run at all. The report still opens |
| Compile current File (SQL*Net) | a file included with `@` is missing. The script stops there |
| Compile current File on a static or plugin file | the upload fails, e.g. because the application or the plugin does not exist |
| Custom trigger runs and calls | a trigger fails or its file is missing. The other triggers still run |
| Export Static Files, Plugin Files, DB Schema, DB Object | the SQL client does not return a readable export |
| Every REST command | the server answers with an error |

`dbFlux: Execute utPLSQL code coverage for current Package` does not fail on a failing test, because the coverage report has no test results.

### 6. Initialize Project opens a configuration panel

- **What changed:** `dbFlux: Initialize Project structure (dbFlux)` and `(dbFlow)` open a [configuration panel](https://github.com/MaikMichel/dbFlux/blob/develop/README.md#configuration-panels) instead of asking step by step. For a dbFlux project you enter the names of users and schemas, and saving offers to create the folders, with or without the scripts for the database users and the APEX workspace. For a dbFlow project the schema and workspace names still come from the project name: change them in `build.env`, saving the panel keeps them.
- **What to do:** choose "Create folders and setup scripts" to get the scripts and `db/_setup/install.sql` as before. They drop existing users with the same names.

### Also check

- After this update there is no "dbFlux was updated" message, because 5.x stored its version where an update removes it. The message works again from 6.0.0 on.
- The snippets you type yourself (`dbf.tbl.*`) need an extension that provides the language `plsql`, see [Prerequisites](https://github.com/MaikMichel/dbFlux/blob/develop/README.md#prerequisites).
- Commands that need SQL*Net are hidden in REST projects and refuse to run there, see [REST connection mode](https://github.com/MaikMichel/dbFlux/blob/develop/README.md#rest-connection-mode).
