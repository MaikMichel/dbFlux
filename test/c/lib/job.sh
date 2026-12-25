#!/usr/bin/env bash
# One level C job (test/c/jobs/<job>.env) in dbFlow's runner container, started by test/c/run.sh as
#
#   bash <dbFlux>/test/c/lib/job.sh <job>
#
# dbFlux is mounted at the same path as on the host, dbFlow (at test/dbflow.ref) at /dbflow.
#
# Bootstrap, following dbFlow's tests/lib/case.sh (step_generate and its helpers):
#   b1. generate the project with dbFlow's setup.sh -g <project> -w (wiz_* exported; FLEX adds its
#       schemas and, with --add_workspace, its workspace), then setup.sh --install (--force when an
#       earlier run left the schemas or the workspace; a REST project installs through SQL*Net)
#   b2. ORDS-enable the app schema (base path: its lowercased name)
#   b3. REST: install rest_compile with the installer of REST_AUTH (install.sql or
#       install_no_oauth.sql) as the app schema, write the client token (and the OAuth client) into
#       apply.env, and, in OAuth mode, fetch an access token
#   b4. render the fixture overlay test/fixtures/c into the project, in the layout of PROJECT_MODE
#   b5. install the fixture's APEX app and REST module as the app schema
#   b6. write values.json: the placeholder values of the environment snapshots for this job
# Cells: every test/c/cells/<name>.sh defines cells_<name>, which runs its cells with run_cell (or
# skip_cell). A cell replays an environment snapshot (test/c/lib/replay.sh) and passes by dbFlow's
# rule (tests/lib/assert.sh): exit 0 and no ORA-/PLS-/SP2- in the output or a *.log written during
# the cell. Its check functions (the hook for per-cell checks) run after it, each as its own step.
# run_cell_expecting is for a cell whose output must hold an error: it names the exit and the output
# it expects. A SQLNET cell runs once per client of SQLCLIS (DBFLOW_SQLCLI is the only key that
# differs from the snapshot). A REST cell gets REST_USES_OAUTH and REST_ALLOW_HTTP from the
# project's apply.env (rest_overrides). After a failed bootstrap step every later step and cell is reported as SKIP.
#
# Layout of /work/<job>:
#   project/   the generated project, overlaid with the fixture; the snapshots' {{WORKSPACE}}
#   steps/     the output of every step, values.json and results.txt (one result per line)
# On failure /work/<job> is copied to /out/<job> (test/c/out/<job> on the host).
# Exits 0 (no step failed) or 1.

set -o nounset -o pipefail

JOB=${1:?usage: job.sh <job>}
C_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DBFLUX="$(cd "${C_DIR}/../.." && pwd)"
JOB_FILE="${C_DIR}/jobs/${JOB}.env"
OVERLAY_DIR="${DBFLUX}/test/fixtures/c"
DBFLOW="${HARNESS_DBFLOW:-/dbflow}"
OUT_DIR="${HARNESS_CASE_OUT:-/out}"
WORK="${HARNESS_WORK:-/work}/${JOB}"
PROJECT_DIR="${WORK}/project"
STEPS_DIR="${WORK}/steps"
VALUES="${STEPS_DIR}/values.json"
# rest.sh's rest_env reads <INSTANCE_DIR>/apply.env: dbFlux works on the project itself
# shellcheck disable=SC2034 # read by dbFlow's tests/lib/rest.sh
INSTANCE_DIR="${PROJECT_DIR}"

# fixed test password of every job's DB_APP_USER, not secret (like dbFlow's versions.env)
APP_PWD="dbFlux_App_46"
DB_TNS="${HARNESS_DB_TNS:-db:1521/FREEPDB1}"
ORDS_URL="${HARNESS_ORDS_URL:-http://ords:8080/ords}"
# the same ORDS through dbFlow's nginx (compose profile cdn), which drops headers with an underscore
CDN_URL="${HARNESS_CDN_URL:-http://nginx/ords}"

# shellcheck source=/dev/null
source "${DBFLOW}/tests/lib/common.sh"
# shellcheck source=/dev/null
source "${DBFLOW}/tests/lib/assert.sh"
# shellcheck source=/dev/null
source "${DBFLOW}/tests/lib/rest.sh"
# shellcheck source=/dev/null
source "${DBFLOW}/tests/lib/fixture.sh"
# shellcheck source=test/c/lib/replay.sh
source "${C_DIR}/lib/replay.sh"
# shellcheck source=test/c/lib/cell_helpers.sh
source "${C_DIR}/lib/cell_helpers.sh"

WORK_READY=NO

collect_failure() {
  rm -rf "${OUT_DIR:?}/${JOB:?}"
  mkdir -p "${OUT_DIR}/${JOB}"
  if [[ ${WORK_READY} == "YES" ]]; then
    log "Copying ${WORK} to ${OUT_DIR}/${JOB}"
    # a bind-mounted /out (Docker Desktop on macOS) refuses the runner's owner and symlink times
    cp -a --no-preserve=ownership,timestamps "${WORK}/." "${OUT_DIR}/${JOB}/"
  else
    echo "job.sh ended with exit $1 before ${WORK} was set up; its output is in the run's output" \
      > "${OUT_DIR}/${JOB}/job-exit.txt"
  fi
  chown -R "${HOST_UID:-0}:${HOST_GID:-0}" "${OUT_DIR}/${JOB}" 2> /dev/null || true
}

on_exit() {
  local rc=$?
  [[ ${rc} -eq 0 ]] || collect_failure "${rc}"
}
trap on_exit EXIT

[[ -f "${JOB_FILE}" ]] || { echo "job.sh: no job ${JOB} (test/c/jobs/${JOB}.env)" >&2; exit 1; }

# the job's settings are never exported, so they cannot override apply.env
JOB_PROJECT="$(case_value "${JOB_FILE}" PROJECT)"
JOB_MODE="$(case_value "${JOB_FILE}" PROJECT_MODE)"
JOB_CONN="$(case_value "${JOB_FILE}" CONN_MODE)"
JOB_REST_AUTH="$(case_value "${JOB_FILE}" REST_AUTH)"
JOB_SQLCLIS="$(case_value "${JOB_FILE}" SQLCLIS | tr ',' ' ')"
JOB_SQLCLI="${JOB_SQLCLIS%% *}"
JOB_APP_USER="$(case_value "${JOB_FILE}" DB_APP_USER)"
JOB_WORKSPACE="$(case_value "${JOB_FILE}" WORKSPACE)"
JOB_APP_ID="$(case_value "${JOB_FILE}" APP_ID)"
# folders and schemas of the data, logic and app parts, as dbFlow's fixtures lay them out
read -r -a JOB_LAYOUT <<< "$(fixture_layout "${JOB_FILE}")" || exit 1
JOB_DATA="${JOB_LAYOUT[3]}"
JOB_LOGIC="${JOB_LAYOUT[4]}"
JOB_APP="${JOB_LAYOUT[5]}"

# git in the generated project, without any user config
export GIT_AUTHOR_NAME="dbFlux level C" GIT_AUTHOR_EMAIL="level-c@dbflux.invalid"
export GIT_COMMITTER_NAME="${GIT_AUTHOR_NAME}" GIT_COMMITTER_EMAIL="${GIT_AUTHOR_EMAIL}"
export GIT_CONFIG_GLOBAL="${WORK}/gitconfig"
unset DBFLOW_JENKINS CLEAR_SCHEMA_ON_INIT

upper() { echo "$1" | tr '[:lower:]' '[:upper:]'; }
lower() { echo "$1" | tr '[:upper:]' '[:lower:]'; }

#########################################
# SQL helpers, each returns non-zero on the first failing command

in_project() { (cd "${PROJECT_DIR}" && "$@" < /dev/null); }

# sql_as_system : the script on stdin as SYSTEM in FREEPDB1
sql_as_system() {
  sqlplus -s -L "system/${DB_SYS_PWD}@${DB_TNS}"
}

# query_as_system <select ...> : prints the single value, nothing else
query_as_system() {
  sql_as_system <<SQL | tr -d '[:space:]'
set heading off feedback off pagesize 0
$1;
exit
SQL
}

# app_connect : the app schema's connect string, the way dbFlow connects (its ADR 0007):
# DB_APP_USER itself when it is the app schema (SINGLE), else DB_APP_USER as proxy (MULTI, FLEX)
app_connect() {
  if [[ "$(upper "${JOB_APP}")" == "$(upper "${JOB_APP_USER}")" ]]; then
    echo "${JOB_APP_USER}/${APP_PWD}@${DB_TNS}"
  else
    echo "${JOB_APP_USER}[${JOB_APP}]/${APP_PWD}@${DB_TNS}"
  fi
}

# sql_as_app : the script on stdin as the app schema
sql_as_app() {
  sqlplus -s -L "$(app_connect)"
}

# query_as_app <select ...> : prints the single value, nothing else
query_as_app() {
  sql_as_app <<SQL | tr -d '[:space:]'
set heading off feedback off pagesize 0
$1;
exit
SQL
}

# 0 if the job's schemas, DB_APP_USER or workspace exist already (a rerun on the same DB)
already_installed() {
  local count
  count="$(query_as_system "select (select count(*) from dba_users
                 where username in (upper('${JOB_DATA}'), upper('${JOB_LOGIC}'), upper('${JOB_APP}'), upper('${JOB_APP_USER}')))
     + (select count(*) from apex_workspaces where workspace = upper('${JOB_WORKSPACE}'))
  from dual")"
  [[ "${count}" =~ ^[0-9]+$ && ${count} -gt 0 ]]
}

# kill_app_sessions : ends the sessions of the job's schemas (ORDS keeps pooled ones), so
# --install --force can drop them
kill_app_sessions() {
  echo "--- ending the sessions of ${JOB_DATA} ${JOB_LOGIC} ${JOB_APP}"
  sql_as_system <<SQL
whenever sqlerror exit failure
set serveroutput on
begin
  for s in (select sid, serial# serial from v\$session
             where username in (upper('${JOB_DATA}'), upper('${JOB_LOGIC}'), upper('${JOB_APP}'))) loop
    execute immediate 'alter system kill session ''' || s.sid || ',' || s.serial || ''' immediate';
    dbms_output.put_line('killed session ' || s.sid || ',' || s.serial);
  end loop;
end;
/
exit
SQL
}

# drop_ords_metadata : ORDS keeps the REST metadata of a schema that --install --force drops. After an
# OAuth job, its privilege would still protect rest_compile, and a token-only job on the same DB
# would get a 401 from ORDS (dbFlow's disable_oauth_protection.sql is the way there for a project).
drop_ords_metadata() {
  echo "--- dropping the ORDS metadata of ${JOB_APP}"
  sql_as_system <<SQL
whenever sqlerror exit failure
begin
  for s in (select 1 from ords_metadata.ords_schemas where parsing_schema = upper('${JOB_APP}')) loop
    ords_admin.drop_rest_for_schema(p_schema => upper('${JOB_APP}'));
  end loop;
  commit;
end;
/
exit
SQL
}

# the ORDS base URL of the job's REST client: token-only through nginx, OAuth straight to ORDS
rest_ords_base() {
  rest_base_url "${JOB_REST_AUTH}" "${ORDS_URL}" "${CDN_URL}"
}

# the job's ORDS alias: b2 maps the app schema to its lowercased name
rest_alias() {
  lower "${JOB_APP}"
}

#########################################
# bootstrap steps

# b1, as dbFlow's step_generate (without the instance and the remote)
step_generate() {
  mkdir -p "${PROJECT_DIR}" || return 1
  git init -q -b develop "${PROJECT_DIR}" || return 1
  ln -s "${DBFLOW}" "${PROJECT_DIR}/.dbFlow" || return 1

  echo "--- setup.sh -g ${JOB_PROJECT} -w"
  (
    export wiz_project_mode="${JOB_MODE}" wiz_conn_mode="${JOB_CONN}" \
           wiz_build_branch=build wiz_create_changelogs=N wiz_depot_path=_depot \
           wiz_stage=develop wiz_sqlcli="${JOB_SQLCLI}" wiz_logpath=_log \
           wiz_clear_schema_on_init=NO \
           wiz_rest_workspace="${JOB_WORKSPACE}" \
           wiz_db_tns="${DB_TNS}" wiz_db_admin_user=sys wiz_db_admin_pwd="${DB_SYS_PWD}" \
           wiz_db_app_user="${JOB_APP_USER}" wiz_db_app_pwd="${APP_PWD}"
    if [[ ${JOB_CONN} == "REST" ]]; then
      local url_stem uses_oauth=FALSE
      url_stem="$(rest_ords_base)/$(rest_alias)"
      [[ ${JOB_REST_AUTH} != "oauth" ]] || uses_oauth=TRUE
      export wiz_rest_app_schema="${JOB_APP}" \
             wiz_rest_sql_url="${url_stem}/dbflow/deploy" \
             wiz_rest_oauth_token_url="${url_stem}/oauth/token" \
             wiz_rest_oauth_basic_b64="" \
             wiz_rest_uses_oauth="${uses_oauth}"
    fi
    in_project bash .dbFlow/setup.sh -g "${JOB_PROJECT}" -w
  ) || return 1

  if [[ ${JOB_MODE} == "FLEX" ]]; then
    # FLEX: "you have to create the schemas by your own" (build.env)
    local schema n=1
    for schema in $(printf '%s\n' "${JOB_DATA}" "${JOB_LOGIC}" "${JOB_APP}" | awk '!seen[$0]++'); do
      echo "--- FLEX: schema ${schema}"
      sed -e "s/\^schema_name/${schema}/g" -e "s/\^wiz_db_app_user/${JOB_APP_USER}/g" \
        "${DBFLOW}/scripts/setup/users/01_schema.sql" > "${PROJECT_DIR}/db/_setup/users/0${n}_create_${schema}.sql" || return 1
      n=$((n + 1))
    done
    # -g starts a FLEX project with the empty folder db/<project>_app; the overlay's folders are
    # numbered, and a project has one folder per schema
    echo "--- FLEX: without the empty folder db/${JOB_APP}"
    (cd "${PROJECT_DIR:?}/db" && find "./${JOB_APP}" -type d -empty -delete && [[ ! -d "./${JOB_APP}" ]]) || return 1
    echo "--- FLEX: workspace ${JOB_WORKSPACE} on schema ${JOB_APP}"
    mkdir -p "${PROJECT_DIR}/apex/${JOB_APP}" || return 1
    in_project bash .dbFlow/setup.sh --add_workspace "${JOB_WORKSPACE}" || return 1
  fi

  local force=()
  if already_installed; then
    echo "--- schemas or workspace of ${JOB_PROJECT} exist (rerun on the same DB): --install --force"
    force=(--force)
    drop_ords_metadata || return 1
    kill_app_sessions || return 1
  fi
  echo "--- setup.sh --install ${force[*]:-}"
  if [[ ${JOB_CONN} == "REST" ]]; then
    # setup.sh --install is SQLNET only: the DBA's part of a REST target comes through SQL*Net,
    # with the environment overriding apply.env
    # shellcheck disable=SC2030 # the override is meant for setup.sh only
    (
      export CONN_MODE=SQLNET DB_TNS="${DB_TNS}" DB_ADMIN_USER=sys DB_ADMIN_PWD="${DB_SYS_PWD}" \
             DB_APP_USER="${JOB_APP_USER}" DB_APP_PWD="${APP_PWD}"
      in_project bash .dbFlow/setup.sh --install ${force[@]+"${force[@]}"}
    ) || return 1
  else
    in_project bash .dbFlow/setup.sh --install ${force[@]+"${force[@]}"} || return 1
  fi

  echo "--- workspace ${JOB_WORKSPACE} exists"
  [[ "$(query_as_system "select count(*) from apex_workspaces where workspace = upper('${JOB_WORKSPACE}')")" == "1" ]] || {
    echo "setup.sh --install did not create the workspace ${JOB_WORKSPACE}"
    return 1
  }
}

# b2: the fixture's REST module and rest_compile need an ORDS-enabled app schema
step_ords_enable() {
  echo "--- ORDS-enable ${JOB_APP}"
  sql_as_system <<SQL
whenever sqlerror exit failure
begin
  ords_admin.enable_schema(
      p_enabled             => true,
      p_schema              => upper('${JOB_APP}'),
      p_url_mapping_type    => 'BASE_PATH',
      p_url_mapping_pattern => lower('${JOB_APP}'),
      p_auto_rest_auth      => false);
  commit;
end;
/
exit
SQL
}

# wait_ords : until ORDS answers HTTP (it starts after the DB is healthy), at most 5 minutes
wait_ords() {
  local status
  for _ in $(seq 60); do
    status="$(curl -s -o /dev/null -w '%{http_code}' "$(rest_ords_base)/")"
    [[ "${status}" != "000" && "${status}" != 5* ]] && return 0
    sleep 5
  done
  echo "ORDS at $(rest_ords_base)/ does not answer (last HTTP ${status:-none})"
  return 1
}

# b3, as dbFlow's rest_install (the project's copy of the installer, run as the app schema)
step_rest_install() {
  local script dir="${PROJECT_DIR}/db/_setup/rest_compile" out="${STEPS_DIR}/rest-install.out" token basic
  script="$(rest_install_script "${JOB_REST_AUTH}")" || return 1
  [[ -f "${dir}/${script}" ]] || { echo "setup.sh did not copy ${script} to db/_setup/rest_compile/"; return 1; }
  echo "--- ${script} as ${JOB_APP}"
  (cd "${dir}" && sql_as_app > "${out}" 2>&1 <<SQL
whenever sqlerror exit failure
set serveroutput on size unlimited
set linesize 4000
@${script}
exit
SQL
  )
  local rc=$?
  cat "${out}"
  [[ ${rc} -eq 0 ]] || return 1

  token="$(rest_install_value "${out}" REST_CLIENT_TOKEN)"
  [[ -n "${token}" ]] || { echo "the installer printed no REST_CLIENT_TOKEN"; return 1; }
  env_file_set "${PROJECT_DIR}/apply.env" REST_CLIENT_TOKEN "${token}" || return 1
  if [[ ${JOB_REST_AUTH} == "oauth" ]]; then
    basic="$(rest_install_value "${out}" REST_OAUTH_BASIC_B64)"
    [[ -n "${basic}" ]] || { echo "the OAuth installer printed no REST_OAUTH_BASIC_B64"; return 1; }
    env_file_set "${PROJECT_DIR}/apply.env" REST_OAUTH_BASIC_B64 "${basic}" || return 1
  fi
  # the compose project's ORDS is plain http
  env_file_set "${PROJECT_DIR}/apply.env" REST_ALLOW_HTTP TRUE || return 1

  wait_ords || return 1
  if [[ ${JOB_REST_AUTH} == "oauth" ]]; then
    echo "--- OAuth access token (client credentials)"
    local access
    access="$(printf 'header = "Authorization: Basic %s"\n' "$(rest_env REST_OAUTH_BASIC_B64)" \
      | curl -sS --config - -X POST --data "grant_type=client_credentials" "$(rest_env REST_OAUTH_TOKEN_URL)" \
      | jq -r '.access_token // empty')"
    [[ -n "${access}" ]] || { echo "no OAuth access token from $(rest_env REST_OAUTH_TOKEN_URL)"; return 1; }
    echo "got an access token"
  fi
}

# the overlay's files below <top> (db, apex, static, plugin, rest), relative to the overlay
overlay_files() {
  (cd "${OVERLAY_DIR}" && find db apex static plugin rest -type f 2> /dev/null) | LC_ALL=C sort
}

# the sed script that moves the overlay's folders to where PROJECT_MODE has them
overlay_relocate() {
  [[ ${JOB_MODE} == "FLEX" ]] || return 0
  printf '%s\n' "s#^\\(apex\\|static\\|plugin\\)/#\\1/${JOB_APP}/${JOB_WORKSPACE}/#;s#^rest/#rest/${JOB_APP}/#"
}

# b4: the overlay rendered with dbFlow's token renderer (fixture_replace_tokens): folders in paths,
# uppercase schemas in content. FLEX moves apex/, static/, plugin/ and rest/ below the app schema
# (and the workspace), as dbFlux expects them. Files are added, nothing generated is removed.
step_overlay() {
  local rel target relocate ws_up
  ws_up="$(upper "${JOB_WORKSPACE}")"
  relocate="$(overlay_relocate)"
  while IFS= read -r rel; do
    target="$(echo "${rel}" | sed -e "${relocate}" \
      | fixture_replace_tokens "${JOB_LAYOUT[0]}" "${JOB_LAYOUT[1]}" "${JOB_LAYOUT[2]}" "${JOB_WORKSPACE}" "${JOB_APP_ID}")" || return 1
    mkdir -p "$(dirname "${PROJECT_DIR}/${target}")" || return 1
    fixture_replace_tokens "$(upper "${JOB_DATA}")" "$(upper "${JOB_LOGIC}")" "$(upper "${JOB_APP}")" "${ws_up}" "${JOB_APP_ID}" \
      < "${OVERLAY_DIR}/${rel}" > "${PROJECT_DIR}/${target}" || return 1
    echo "${target}"
  done < <(overlay_files)
}

# the path of an overlay folder (apex/f__APPID__, rest/modules/demo) in the project
overlay_target() {
  echo "$1" | sed -e "$(overlay_relocate)" -e "s/__APPID__/${JOB_APP_ID}/g"
}

# install_fixture_app <app-dir> : installs the overlay's APEX app into the job's workspace as the app
# schema. An app of that id is replaced, so a cell can bring the app back to the fixture's state.
install_fixture_app() {
  (cd "$1" && sql_as_app <<SQL
whenever sqlerror exit failure
begin
  apex_application_install.set_workspace(upper('${JOB_WORKSPACE}'));
  apex_application_install.set_application_id(${JOB_APP_ID});
  apex_application_install.set_schema(upper('${JOB_APP}'));
end;
/
@install.sql
exit
SQL
  ) || return 1
  [[ "$(query_as_system "select count(*) from apex_applications where application_id = ${JOB_APP_ID} and workspace = upper('${JOB_WORKSPACE}')")" == "1" ]] || {
    echo "the APEX app ${JOB_APP_ID} is not in the workspace ${JOB_WORKSPACE}"
    return 1
  }
  [[ "$(query_as_system "select (select count(*) from apex_application_static_files where application_id = ${JOB_APP_ID})
      || '/' || (select count(*) from apex_appl_plugin_files where application_id = ${JOB_APP_ID} and plugin_name = 'DEMO_PLUGIN') from dual")" == "4/2" ]] || {
    echo "the APEX app ${JOB_APP_ID} does not hold the fixture's 4 static files and the 2 files of DEMO_PLUGIN"
    return 1
  }
}

# b5: the APEX app into the job's workspace and the REST module, both as the app schema
step_install_app_and_module() {
  local app_dir module
  app_dir="${PROJECT_DIR}/$(overlay_target apex/f__APPID__)"
  echo "--- APEX app ${JOB_APP_ID} into ${JOB_WORKSPACE} (${app_dir#"${PROJECT_DIR}/"})"
  install_fixture_app "${app_dir}" || return 1

  module="${PROJECT_DIR}/$(overlay_target rest/modules/demo)/demo.module.sql"
  echo "--- REST module demo (${module#"${PROJECT_DIR}/"})"
  sql_as_app <<SQL || return 1
whenever sqlerror exit failure
@${module}
exit
SQL
  [[ "$(query_as_app "select count(*) from user_ords_modules where name = 'demo'")" == "1" ]] || {
    echo "the REST module demo is not installed"
    return 1
  }
}

# b6: the values of the snapshots' placeholders for this job (levels B and C fill them in)
step_values() {
  local rest_url="" token_url="" basic="" client_token=""
  if [[ ${JOB_CONN} == "REST" ]]; then
    rest_url="$(rest_env REST_SQL_URL)"
    token_url="$(rest_env REST_OAUTH_TOKEN_URL)"
    basic="$(rest_env REST_OAUTH_BASIC_B64)"
    client_token="$(rest_env REST_CLIENT_TOKEN)"
  fi
  # shellcheck disable=SC2031 # DB_TNS is unchanged here
  jq -n --arg WORKSPACE "${PROJECT_DIR}" --arg TNS "${DB_TNS}" --arg APP_PWD "${APP_PWD}" \
        --arg ADMIN_PWD "${DB_SYS_PWD}" --arg APP_ID "${JOB_APP_ID}" \
        --arg REST_URL "${rest_url}" --arg REST_TOKEN_URL "${token_url}" \
        --arg REST_BASIC_B64 "${basic}" --arg REST_CLIENT_TOKEN "${client_token}" \
        '$ARGS.named' > "${VALUES}" || return 1
  jq 'with_entries(if (.key | test("PWD|B64|TOKEN$")) and .value != "" then .value = "***" else . end)' "${VALUES}"
}

#########################################
# cells (the API of test/c/cells/*.sh)

BOOTSTRAP_OK=NO
CELLS_RC=0
CELL_SETUP=""

# cell_replay <snapshot> [KEY=VALUE...] : replays test/snapshots/<snapshot>.json in the project
cell_replay() {
  local snapshot="${DBFLUX}/test/snapshots/$1.json"
  shift
  [[ -f "${snapshot}" ]] || { echo "no environment snapshot ${snapshot}"; return 1; }
  replay_snapshot "${snapshot}" "${VALUES}" "${PROJECT_DIR}" "$@"
}

# skip_cell <id> <title> <reason> : a cell that cannot pass yet; the reason must name the open
# ticket it waits for (#<n>), the release gate allows no other skip
skip_cell() {
  local id=$1 title=$2 reason=$3
  if [[ ! "${reason}" =~ \#[0-9]+ ]]; then
    ASSERT_RESULTS+=( "FAIL:${id}:${title}" )
    echo "FAIL - cell ${id}: ${title}: skipped without a linked ticket (${reason})"
    CELLS_RC=1
    return 1
  fi
  ASSERT_RESULTS+=( "SKIP:${id}:${title}" )
  echo "SKIP - cell ${id}: ${title}: ${reason}"
}

skip_after_failed_bootstrap() {
  ASSERT_RESULTS+=( "SKIP:$1:$2" )
  echo "SKIP - cell $1: $2: the bootstrap failed"
}

# rest_overrides : prints the KEY=VALUE overrides of a REST cell, one per line. The REST snapshots
# are of an OAuth project that talks https; the job's project has its own two settings in apply.env,
# and the provider passes them as these keys. Nothing for a SQLNET job.
rest_overrides() {
  [[ ${JOB_CONN} == "REST" ]] || return 0
  echo "DBFLOW_REST_USES_OAUTH=$(rest_env REST_USES_OAUTH)"
  echo "DBFLOW_REST_ALLOW_HTTP=$(rest_env REST_ALLOW_HTTP)"
}

# run_cell <id> <title> <snapshot> [<check>...] : replays the snapshot (SQLNET: once per client of
# SQLCLIS, DBFLOW_SQLCLI set to it), then runs each check function as its own step. A check sees
# CELL_STARTED, the DB's sysdate before the replay (YYYYMMDDHH24MISS), and CELL_LOG, the replay's
# output. CELL_SETUP names a function that runs before every replay, as its own step: what the cell
# must change is put into another state there, so a script that does nothing fails its checks.
run_cell() {
  local id=$1 title=$2 snapshot=$3
  shift 3
  run_cell_expecting "${id}" "${title}" "${snapshot}" "" "" "" "$@"
}

# expect_replay <ok|fail> <regex> <snapshot> [KEY=VALUE...] : cell_replay with its output in
# CELL_LOG, judged by run_cell_expecting's rule; prints the output only when it does not hold
expect_replay() {
  local expect=$1 regex=$2 rc=0 reason=""
  shift 2
  cell_replay "$@" > "${CELL_LOG}" 2>&1 || rc=$?
  if [[ ${expect} == "ok" && ${rc} -ne 0 ]]; then
    reason="exit ${rc}, expected 0"
  elif [[ ${expect} == "fail" && ${rc} -eq 0 ]]; then
    reason="exit 0, but the script must fail"
  elif [[ ${expect} != "ok" && ${expect} != "fail" ]]; then
    reason="unknown expectation '${expect}' (ok or fail)"
  elif ! sed 's/\x1b\[[0-9;]*m//g' "${CELL_LOG}" | grep -E -- "${regex}" > /dev/null; then
    reason="exit ${rc} as expected, but no line matches ${regex}"
  fi
  [[ -n "${reason}" ]] || return 0
  cat "${CELL_LOG}"
  echo "${reason}"
  return 1
}

# run_cell_expecting <id> <title> <snapshot> <ok|fail> <regex> <overrides> [<check>...] : like
# run_cell, for a cell whose output must hold an error, so dbFlow's rule cannot judge it. It passes
# when the script exits 0 (ok) or non-zero (fail) and a line of its output, without the colors,
# matches the extended <regex>. <overrides> are KEY=VALUE pairs separated by blanks, on top of the snapshot. An empty
# expectation means dbFlow's rule (run_cell).
run_cell_expecting() {
  local id=$1 title=$2 snapshot=$3 expect=$4 regex=$5 extra=$6 cli check cell_id clis label entry
  shift 6
  if [[ ${BOOTSTRAP_OK} != "YES" ]]; then
    skip_after_failed_bootstrap "${id}" "${title}"
    return 1
  fi
  clis="-"
  [[ ${JOB_CONN} != "SQLNET" ]] || clis="${JOB_SQLCLIS}"
  for cli in ${clis}; do
    cell_id="${id}"
    label="${title}"
    local overrides=()
    if [[ ${cli} != "-" ]]; then
      cell_id="${id}.${cli}"
      label="${title} (${cli})"
      overrides=("DBFLOW_SQLCLI=${cli}")
    fi
    while IFS= read -r entry; do
      overrides+=("${entry}")
    done < <(rest_overrides)
    for entry in ${extra}; do
      overrides+=("${entry}")
    done
    if [[ -n "${CELL_SETUP:-}" ]]; then
      if ! assert_step "${cell_id}.setup" "${label}: ${CELL_SETUP}" ok "${STEPS_DIR}/cell-${cell_id}.setup.log" "${CELL_SETUP}"; then
        CELLS_RC=1
        continue
      fi
    fi
    # last_ddl_time has whole seconds: after a second's pause, nothing done before the cell has
    # a time of CELL_STARTED or later
    sleep 1
    CELL_STARTED="$(query_as_system "select to_char(sysdate, 'YYYYMMDDHH24MISS') from dual")"
    CELL_LOG="${STEPS_DIR}/cell-${cell_id}.log"
    export CELL_STARTED CELL_LOG
    local command=(cell_replay) step_log="${CELL_LOG}"
    if [[ -n "${expect}" ]]; then
      command=(expect_replay "${expect}" "${regex}")
      step_log="${STEPS_DIR}/cell-${cell_id}.expect.log"
    fi
    if ! assert_step "${cell_id}" "${label}" ok "${step_log}" \
         "${command[@]}" "${snapshot}" ${overrides[@]+"${overrides[@]}"}; then
      CELLS_RC=1
      continue
    fi
    for check in "$@"; do
      assert_step "${cell_id}.${check}" "${label}: ${check}" ok \
        "${STEPS_DIR}/cell-${cell_id}.${check}.log" "${check}" || CELLS_RC=1
    done
  done
}

# check helper: object_valid_since <owner> <name> <type> : the object is VALID and was compiled
# during the cell (last_ddl_time not before CELL_STARTED)
object_valid_since() {
  local status
  status="$(query_as_system "select status || '/' || case when last_ddl_time >= to_date('${CELL_STARTED}', 'YYYYMMDDHH24MISS') then 'NEW' else 'OLD' end
    from dba_objects where owner = upper('$1') and object_name = upper('$2') and object_type = upper('$3')")"
  echo "--- $1.$2 ($3): ${status:-missing}"
  [[ "${status}" == "VALID/NEW" ]]
}

#########################################

main() {
  log "Level C job ${JOB}: ${JOB_MODE} x ${JOB_CONN}${JOB_REST_AUTH:+ (${JOB_REST_AUTH})} x ${JOB_SQLCLIS}, project ${JOB_PROJECT}, workspace ${JOB_WORKSPACE}"
  if [[ ${JOB_CONN} == "REST" ]] && ! rest_install_script "${JOB_REST_AUTH}" > /dev/null; then
    exit 1
  fi

  rm -rf "${WORK}"
  mkdir -p "${STEPS_DIR}"
  WORK_READY=YES
  export ASSERT_LOG_DIRS="${PROJECT_DIR}"

  local rc=0
  assert_next b1 "generate the project and setup.sh --install" ok "${STEPS_DIR}/b1-generate.log" step_generate || rc=1
  assert_next b2 "ORDS-enable the app schema" ok "${STEPS_DIR}/b2-ords-enable.log" step_ords_enable || rc=1
  if [[ ${JOB_CONN} == "REST" ]]; then
    assert_next b3 "install rest_compile (${JOB_REST_AUTH}), client token into apply.env" ok \
      "${STEPS_DIR}/b3-rest-install.log" step_rest_install || rc=1
  fi
  assert_next b4 "render the fixture overlay into the project" ok "${STEPS_DIR}/b4-overlay.log" step_overlay || rc=1
  assert_next b5 "install the fixture's APEX app and REST module" ok "${STEPS_DIR}/b5-app-module.log" step_install_app_and_module || rc=1
  assert_next b6 "placeholder values of the snapshots" ok "${STEPS_DIR}/b6-values.log" step_values || rc=1
  [[ ${rc} -ne 0 ]] || BOOTSTRAP_OK=YES

  local cell_file name
  for cell_file in "${C_DIR}"/cells/*.sh; do
    [[ -f "${cell_file}" ]] || continue
    name="$(basename "${cell_file}" .sh)"
    # shellcheck source=/dev/null
    source "${cell_file}"
    log "Cells ${name}"
    "cells_${name}"
  done
  [[ ${CELLS_RC} -eq 0 ]] || rc=1

  echo "--- ${JOB}: ${ASSERT_RESULTS[*]+"${ASSERT_RESULTS[*]}"}"
  : > "${STEPS_DIR}/results.txt"
  local result
  for result in ${ASSERT_RESULTS[@]+"${ASSERT_RESULTS[@]}"}; do
    echo "${result}" >> "${STEPS_DIR}/results.txt"
  done
  return "${rc}"
}

# sourced, it only defines its functions (src/test/suite/b/levelCCells.test.ts)
[[ "${BASH_SOURCE[0]}" != "$0" ]] || main
