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
| `test/snapshots/upload/` | The upload SQL files of static and plugin files, recorded by level A. |
| `test/fixtures/c/` | The overlay added to the project that dbFlow generates. It uses dbFlow's tokens (`__DATA__`, `__LOGIC__`, `__APP__`, `__WS__`, `__APPID__`) and is rendered for each mode by dbFlow's `fixture_replace_tokens`. FLEX moves `apex/`, `static/` and `rest/` below the app schema. |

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
5. Installs the APEX app and the REST module of the overlay.
6. Writes `steps/values.json` with the placeholder values: `WORKSPACE`, `TNS`, `APP_PWD`, `ADMIN_PWD`, `APP_ID`, `REST_URL`, `REST_TOKEN_URL`, `REST_BASIC_B64`, `REST_CLIENT_TOKEN`.

## Cells (`cells/<name>.sh`)

Each file defines `cells_<name>`. `job.sh` calls it once per job, and `$JOB` names the job.

- `run_cell <id> <title> <snapshot> [<check>...]` replays `test/snapshots/<snapshot>.json` in the project (`lib/replay.sh`). A SQLNET cell runs once per client in `SQLCLIS`, with `DBFLOW_SQLCLI` set to that client. The cell passes by dbFlow's rule: exit 0, and no `ORA-`, `PLS-` or `SP2-` in the output or in a `*.log` file written during the cell. Then each check function runs as its own step. A check sees `CELL_STARTED` (the DB time before the replay) and `CELL_LOG`. Helpers: `object_valid_since`, `query_as_app`, `query_as_system`, `sql_as_app`, `sql_as_system`.
- A REST cell gets `DBFLOW_REST_USES_OAUTH` and `DBFLOW_REST_ALLOW_HTTP` from the project's `apply.env`, because the snapshots are of an OAuth project over https.
- `run_cell_expecting <id> <title> <snapshot> <ok|fail> <regex> <overrides> [<check>...]` is for a cell whose output must hold an error, which dbFlow's rule can't judge. It checks the exit (`ok`: 0, `fail`: non-zero) and that a line of the output, without colors, matches the regex. `<overrides>` are `KEY=VALUE` pairs on top of the snapshot, e.g. another file or a wrong client token.
- `CELL_PREPARE=<function>` runs that function before every replay, as its own step `<id>.prepare`. It puts what the cell must change into another state (drops the object, uploads other content, removes the report), so a script that does nothing fails its checks. Set it to `""` when the cells that need it are done.
- `cell_step <id> <title> <function>` runs a cleanup after the cells of a file: the cells of a job share one DB, so each file removes what it added. This and other helpers for objects, project files and reports are in `lib/cell_helpers.sh`.
- `skip_cell <id> <title> <reason>` marks a cell that can't pass yet. The reason must name its open ticket (`#<n>`), because the release gate allows no other skip.

Static and plugin files are uploaded by an SQL file that dbFlux writes before the task starts (minifiers and template are TypeScript). Level A records these files in `test/snapshots/upload/<snapshot>.sql` (`assertUploadSnapshot`), and the cell puts the recorded file at the snapshot's path.

| File | Cells |
|---|---|
| `compileFile.sh` | Compile current File: packages in every mode, `db/_setup`, reports, static and plugin files, a compile error as a problem line, an upload that fails, a wrong client token |
| `compileSchemas.sh` | Compile selected Schemas: SQLNET in every mode and REST, invalid objects and problem lines |
| `runTrigger.sh` | Run trigger for current File: SQLNET in every mode |
| `utplsql.sh` | The three utPLSQL commands: SQLNET in every mode, console log, HTML Report, coverage, a failing test |

The bash replay and the TypeScript replay are kept in step by `src/test/suite/b/levelCReplay.test.ts`.
