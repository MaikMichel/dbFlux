# Level C: dist/shell against a real database

Level C (see `GLOSSARY.md`, test level) runs the `dist/shell` scripts in dbFlow's runner container, against the `db`, `ords` and `nginx` containers of dbFlow's test harness. It replays the **environment snapshots** of level A (`test/snapshots/`), so it checks the same script and `DBFLOW_*` environment that level A checks against the provider. Why it does not start VS Code: `docs/adr/0001-level-c-runs-scripts-not-vscode.md`.

## Running it

```bash
git clone https://github.com/MaikMichel/dbFlow.git ../dbFlow-c
git -C ../dbFlow-c checkout "$(grep -v '^#' test/dbflow.ref)"
DBFLOW_HOME=../dbFlow-c test/c/run.sh sqlnet-single     # one job
DBFLOW_HOME=../dbFlow-c test/c/run.sh --all             # every job, one DB
```

You need Docker with compose and bash; you don't need Oracle clients or Node. Docker needs at least 6 GB of memory (dbFlow's `tests/README.md`). Docker must be able to mount `DBFLOW_HOME` and this checkout (on macOS: below a shared folder such as `/Users`, not `/private/tmp`). The images (about 4.6 GB) are pulled when they are missing. `HARNESS_KEEP=YES` leaves the stack running for the next run. A failed job leaves its work folder and the compose logs in `test/c/out/<job>/`. The comments at the top of `run.sh` list every setting.

## What is pinned where

| File | Holds |
|---|---|
| `test/dbflow.ref` | The dbFlow commit or tag. Its `tests/versions.env` pins the images, and its compose files, nginx proxy, `setup.sh` and rest_compile installer are used as they are. `run.sh` warns when `DBFLOW_HOME` is at another commit. |
| `test/c/compose.yml` | The override that mounts this checkout read-only into the runner, at the same path as on the host. |
| `test/c/jobs/<job>.env` | One CI job each: project, mode, connection, clients, workspace, APP_ID. The names must be the ones level A uses (`src/test/helpers/fixtureProjects.ts`), because the snapshots hold them literally. |
| `test/snapshots/upload/` | The upload snapshots: the upload SQL files of static and plugin files, recorded by level A. |
| `test/snapshots/setup/` | The setup scripts the dbFlux configuration panel writes (users, workspace, `install.sql`) for SINGLE and MULTI, recorded by level A. |
| `test/fixtures/c/` | The overlay added to the project that dbFlow generates. It uses dbFlow's tokens (`__DATA__`, `__LOGIC__`, `__APP__`, `__WS__`, `__APPID__`) and is rendered for each mode by dbFlow's `fixture_replace_tokens`. FLEX moves `apex/`, `static/`, `plugin/` and `rest/` below the app schema. |

## Jobs

| Job | Mode | Connection | Clients |
|---|---|---|---|
| `sqlnet-single` | SINGLE (`demo`) | SQLNET | sqlplus, SQLcl |
| `sqlnet-multi` | MULTI (`demo_multi_*`) | SQLNET | sqlplus, SQLcl |
| `sqlnet-flex` | FLEX (`01_demo_flex_data`, `02_demo_flex_app`) | SQLNET | sqlplus, SQLcl |
| `rest-oauth` | SINGLE (`demo`) | REST, OAuth, straight to ORDS | (curl) |
| `rest-token` | SINGLE (`demo`) | REST, token-only, through nginx (`underscores_in_headers off`) | (curl) |

## Bootstrap (`lib/job.sh`, in the runner)

This follows dbFlow's `tests/lib/case.sh`:

1. `setup.sh -g <project> -w` and `setup.sh --install`. FLEX first adds its schemas and its workspace. A rerun on the same DB drops the app schema's ORDS metadata (an OAuth job's privilege would refuse a token-only job) and uses `--force`.
2. ORDS-enables the app schema.
3. REST only: installs rest_compile (`install.sql` or `install_no_oauth.sql`), writes the client token, the OAuth client and `REST_ALLOW_HTTP=TRUE` into `apply.env`, and fetches an OAuth access token.
4. Renders the overlay.
5. Installs the APEX app and the REST module of the overlay. The app holds four static files (`js/demo.js` with its `.min.js` and `.js.map`, `css/demo.css`) and the plugin `DEMO_PLUGIN` with two files. Their content (`... in the DB`) differs from the files in `static/` and `plugin/`, so an export can be told from the overlay.
6. Writes `steps/values.json` with the placeholder values: `WORKSPACE`, `TNS`, `APP_PWD`, `ADMIN_PWD`, `APP_ID`, `REST_URL`, `REST_TOKEN_URL`, `REST_BASIC_B64`, `REST_CLIENT_TOKEN`.

## Cells (`cells/<name>.sh`)

Each file defines `cells_<name>`. `job.sh` calls it once per job, and `$JOB` names the job.

- `run_cell <id> <title> <snapshot> [<check>...]` replays `test/snapshots/<snapshot>.json` in the project (`lib/replay.sh`). A SQLNET cell runs once per client in `SQLCLIS`, with `DBFLOW_SQLCLI` set to that client. The cell passes by dbFlow's rule: exit 0, and no `ORA-`, `PLS-` or `SP2-` in the output or in a `*.log` file written during the cell. Then each check function runs as its own step. A check sees `CELL_STARTED` (the DB time before the replay) and `CELL_LOG`. Helpers: `object_is`, `query_as_app`, `query_as_system`, `sql_as_app`, `sql_as_system`.
- A REST cell gets `DBFLOW_REST_USES_OAUTH` and `DBFLOW_REST_ALLOW_HTTP` from the project's `apply.env`, because the snapshots are of an OAuth project over https.
- `run_cell_expecting <id> <title> <snapshot> <ok|fail> <regex> <overrides> [<check>...]` is for a cell whose output must hold an error, which dbFlow's rule can't judge. It checks the exit (`ok`: 0, `fail`: non-zero) and that a line of the output, without colors, matches the regex. `<overrides>` are `KEY=VALUE` pairs on top of the snapshot, e.g. another file or a wrong client token.
- `CELL_SETUP=<function>` before `run_cell` runs that function before every replay (so once per client), as its own step. It prepares what the replay needs, e.g. the recorded upload SQL file or the objects a script calls, and puts what the cell must change into another state, so a script that does nothing fails its checks. It stays set for the cells after it: set it back to empty at the end of the file.
- `CELL_CLIS=<clients>` before `run_cell` runs the cell with these clients instead of `SQLCLIS`. Export APEX Application, Export APEX Plugin and Export REST Module use it: `export_app.sh`, `export_plug.sh` and `export_rest.sh` always call SQLcl (`apex export` and `rest export` are SQLcl commands), so a second run with sqlplus would be the same run.
- `skip_cell <id> <title> <reason>` marks a cell that can't pass yet. The reason must name its open ticket (`#<n>`), because the release gate allows no other skip.
- `cell_step <id> <title> <function> [<arg>...]` is a step that replays no snapshot and passes by the same rule: what the cells of a file share before they run (`exports.begin`), a check without a replay (every case of `restContract.sh`), or a cleanup. The cells of a job share one DB, so each file removes what it added. This and other helpers for objects, project files and reports are in `lib/cell_helpers.sh`.

Static and plugin files are uploaded by an SQL file that dbFlux writes before the task starts (minifiers and template are TypeScript). Level A records these files as **upload snapshots** in `test/snapshots/upload/<snapshot>.sql` (`assertUploadSnapshot`), and the cell puts the recorded file at the snapshot's path. REST mode writes the same files as SQLNET, so its cells use those, with the APP_ID of their job.

| File | Cells |
|---|---|
| `compileFile.sh` | Compile current File: packages in every mode, `db/_setup`, the setup scripts of the dbFlux configuration panel, reports, REST modules, `install.sql` of an application, static and plugin files, a compile error as a problem line, a missing `@` include, an upload that fails, a wrong client token |
| `compileSchemas.sh` | Compile selected Schemas: SQLNET in every mode and REST, invalid objects and problem lines |
| `exports.sh` | The export commands and Remove Static Application File: SQLNET in every mode and REST |
| `runTrigger.sh` | Run trigger for current File: SQLNET in every mode, a missing trigger file |
| `utplsql.sh` | The three utPLSQL commands: SQLNET in every mode, console log, HTML Report, coverage, a failing test |

Run SQLcl and Run SQL+ have no cell: they only open a terminal with the client, for the user to type in. They run no script of `dist/shell`, so there is no environment snapshot to replay. Level A checks the client and the connect string of the terminal (`src/test/suite/a/compileCells.snapshot.test.ts`).

The bash replay and the TypeScript replay are kept in step by `src/test/suite/b/levelCReplay.test.ts`. `src/test/suite/b/levelCCells.test.ts` runs the cells without a database and fails for a snapshot that no cell replays in a job of its mode.

## The contract of the fake rest_compile (`lib/rest_contract.sh`)

`cells/restContract.sh` sends the requests of `lib/rest_contract.sh` to the real rest_compile and ORDS in the jobs `rest-oauth` and `rest-token`, and compares each answer with its fixture in `test/fakes/rest_compile/`: HTTP status, content type, and every key, value type and value of the JSON body. Of a volatile value (times, ids, versions) only the type counts. An ORDS error page must show the same text as its fixture, an export must be a ZIP with the file the scripts look for. `src/test/suite/b/restContract.test.ts` sends the same requests to the fake.

When a case fails in level C, the real answer is right: correct the fixture, or the rule in `src/test/helpers/fakeRestCompile.ts`, and what relied on it. A new fixture needs a case, or its reason in `contract_not_provoked`; the step `restContract.fixtures` fails otherwise and prints the reasons as `NOT COMPARED`.

Not compared: in `rest-token`, `token.json`, `ords-401.json` and `ords-401.html`. A token-only installation has neither an OAuth client nor an OAuth privilege; `rest-oauth` compares all three.
