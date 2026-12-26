#!/usr/bin/env bash
# Level C cells of "Run trigger for current File" (sourced by test/c/lib/job.sh, see its cell API). The
# snapshots hold one custom trigger call (demo_pkg.get_script, its result is written to
# scripts/generated.sql and run) and one custom trigger run (scripts/after_compile.sql with two
# parameters, one with a blank). Each script leaves a row in demo_trigger_log.
# shellcheck disable=SC2034 # CELL_SETUP is read by run_cell (lib/job.sh)

# what demo_pkg.get_script returns: two statements on lines of their own, one line longer than the
# 128 characters a client could split it at
trigger_script() {
  printf "insert into demo_trigger_log (step, value) values ('generated', '%s');\ncommit;\n" "$(printf 'x%.0s' {1..200})"
}

prepare_trigger() {
  local scripts
  scripts="$(app_file scripts)"
  mkdir -p "${PROJECT_DIR}/${scripts}" || return 1
  remove_project_files "${scripts}/generated.sql" "${scripts}/generated.sql~"
  printf "insert into demo_trigger_log (step, value) values ('after compile', '&1/&2');\ncommit;\n" \
    > "${PROJECT_DIR}/${scripts}/after_compile.sql" || return 1
  drop_object "${JOB_APP}" table demo_trigger_log || return 1
  sql_as "${JOB_APP}" <<SQL || return 1
whenever sqlerror exit failure
set define off
create table demo_trigger_log (id number generated always as identity, step varchar2(20), value varchar2(400));
create or replace package demo_pkg is
  procedure run;
  function get_script return clob;
end demo_pkg;
/
create or replace package body demo_pkg is
  procedure run is
  begin
    null;
  end run;
  function get_script return clob is
  begin
    return q'~$(trigger_script)~';
  end get_script;
end demo_pkg;
/
exit
SQL
  require_object "${JOB_APP}" demo_pkg "package body" VALID
}

check_generated_script() {
  local file
  file="${PROJECT_DIR}/$(app_file scripts/generated.sql)"
  echo "--- $(app_file scripts/generated.sql), without the blank lines at its end"
  diff <(trigger_script) <(sed -e :a -e '/^[[:space:]]*$/{$d;N;ba' -e '}' "${file}")
}

check_scripts_ran_in_order() {
  local steps
  steps="$(query_as_system "select listagg(step || ':' || case when length(value) = 200 then '200' else value end, ',') within group (order by id)
    from ${JOB_APP}.demo_trigger_log")"
  echo "--- demo_trigger_log: ${steps:-empty}"
  # query_as_system removes the blanks
  [[ "${steps}" == "generated:200,aftercompile:firstvalue/second" ]]
}

# the command runs the triggers only: the package with get_script is still there, not the file's
check_file_not_compiled() {
  [[ "$(query_as_system "select count(*) from dba_procedures where owner = upper('${JOB_APP}')
    and object_name = 'DEMO_PKG' and procedure_name = 'GET_SCRIPT'")" == "1" ]]
}

# another custom trigger run, after one whose file is missing
prepare_missing_trigger_file() {
  prepare_trigger || return 1
  remove_project_files "$(app_file scripts/missing.sql)"
  printf "insert into demo_trigger_log (step, value) values ('second run', 'ran');\ncommit;\n" > "${PROJECT_DIR}/$(app_file scripts/second.sql)"
}

check_second_trigger_ran() {
  [[ "$(query_as_system "select count(*) from ${JOB_APP}.demo_trigger_log where step = 'second run'")" == "1" ]] || {
    echo "the custom trigger run after the missing file did not run"
    return 1
  }
}

cleanup_trigger() {
  local scripts
  scripts="$(app_file scripts)"
  remove_project_files "${scripts}/second.sql" "${scripts}/generated.sql" "${scripts}/generated.sql~" "${scripts}/after_compile.sql" || return 1
  drop_object "${JOB_APP}" table demo_trigger_log || return 1
  install_app_file sources/packages/demo_pkg.pks sources/packages/demo_pkg.pkb
}

cells_runTrigger() {
  local snapshot missing connection
  case "${JOB}" in
    sqlnet-single) snapshot=runTrigger.SQLNET ;;
    sqlnet-multi)  snapshot=runTrigger.SQLNET.multi ;;
    sqlnet-flex)   snapshot=runTrigger.SQLNET.flex ;;
    # a SQLNET-only command
    *) return 0 ;;
  esac
  CELL_SETUP=prepare_trigger
  run_cell "${snapshot}" "Run trigger for current File / SQLNET, ${JOB_MODE}" "${snapshot}" \
    check_generated_script check_scripts_ran_in_order check_file_not_compiled
  CELL_SETUP=prepare_missing_trigger_file
  missing="$(app_file scripts/missing.sql)"
  connection="$(schema_user "${JOB_APP}")/\"${APP_PWD}\"@${DB_TNS}"
  run_cell_expecting "${snapshot}.missing-file" "Run trigger for current File / SQLNET, ${JOB_MODE}: a missing trigger file fails, the next one runs" \
    "${snapshot}" fail "Error when running @${missing}" \
    "DBFLOW_CONN_RUNS=${connection}°${connection} DBFLOW_FILE_RUNS=@${missing}°@$(app_file scripts/second.sql)" check_second_trigger_ran
  CELL_SETUP=""
  cell_step "${snapshot}.cleanup" "drop the cell's objects" cleanup_trigger
}
