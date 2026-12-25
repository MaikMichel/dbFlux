#!/usr/bin/env bash
# Level C cells of "Compile selected Schemas" (sourced by test/c/lib/job.sh, see its cell API). The
# snapshots pick every schema of the job and compile the invalid objects only.
# shellcheck disable=SC2034 # CELL_SETUP is read by run_cell (lib/job.sh)

# an INVALID procedure in every schema, which compiles because what it calls exists by now
setup_invalid_objects() {
  local schema
  for schema in $(job_schemas); do
    drop_object "${schema}" procedure demo_callee_prc || return 1
    sql_as "${schema}" <<SQL || return 1
whenever sqlerror exit failure
create or replace procedure demo_caller_prc is begin demo_callee_prc; end;
/
create or replace procedure demo_callee_prc is begin null; end;
/
exit
SQL
    require_object "${schema}" demo_caller_prc procedure INVALID || return 1
  done
}

check_every_schema_compiled() {
  local schema
  for schema in $(job_schemas); do
    object_valid_since "${schema}" demo_caller_prc procedure || return 1
    [[ ${JOB_CONN} == "REST" ]] || log_has "${CELL_LOG}" "^DB-User: +$(upper "${schema}")$" || return 1
  done
}

check_no_errors_reported() {
  local expected=1 count
  [[ ${JOB_CONN} == "REST" ]] || expected="$(job_schemas | wc -l)"
  count="$(grep -c "Success" "${CELL_LOG}")"
  echo "--- ${count} schemas reported without errors, expected $((expected))"
  [[ ${count} -eq $((expected)) ]]
}

# the broken package next to a utPLSQL suite whose body is broken too: each error has its own file
setup_broken_objects() {
  install_app_file sources/packages/demo_broken_pkg.pks sources/packages/demo_broken_pkg.pkb \
    tests/packages/test_demo_pkg.pks || return 1
  sql_as "${JOB_APP}" <<'SQL' || return 1
whenever sqlerror exit failure
create or replace package body test_demo_pkg is
  procedure run_runs is
  begin
    null
  end run_runs;
end test_demo_pkg;
/
exit
SQL
  require_object "${JOB_APP}" demo_broken_pkg "package body" INVALID \
    && require_object "${JOB_APP}" test_demo_pkg "package body" INVALID
}

check_test_package_problem() {
  log_has "${CELL_LOG}" "^ERROR PLS-00103 $(app_file tests/packages/test_demo_pkg.pkb):5:[0-9]+ +Encountered the symbol"
}

cleanup_compile_objects() {
  local schema
  for schema in $(job_schemas); do
    drop_object "${schema}" procedure demo_caller_prc && drop_object "${schema}" procedure demo_callee_prc || return 1
  done
  drop_object "${JOB_APP}" package demo_broken_pkg && drop_object "${JOB_APP}" package test_demo_pkg
}

cells_compileSchemas() {
  local snapshot title="Compile selected Schemas / ${JOB_CONN}, ${JOB_MODE}"
  case "${JOB}" in
    sqlnet-single) snapshot=compileSchemas.SQLNET ;;
    sqlnet-multi)  snapshot=compileSchemas.SQLNET.multi ;;
    sqlnet-flex)   snapshot=compileSchemas.SQLNET.flex ;;
    rest-*)        snapshot=compileSchemas.REST ;;
    *) return 0 ;;
  esac
  CELL_SETUP=setup_invalid_objects
  run_cell "${snapshot}" "${title}: the invalid objects of every schema" "${snapshot}" check_every_schema_compiled check_no_errors_reported
  CELL_SETUP=setup_broken_objects
  run_cell_expecting "${snapshot}.problems" "${title}: a broken package shows its problem line" "${snapshot}" \
    ok "^ERROR PLS-00103 $(app_file sources/packages/demo_broken_pkg.pkb):5:[0-9]+ +Encountered the symbol" "" check_test_package_problem
  CELL_SETUP=""
  cell_step "${snapshot}.cleanup" "drop the cell's objects" cleanup_compile_objects
}
