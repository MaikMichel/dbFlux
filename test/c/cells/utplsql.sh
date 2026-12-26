#!/usr/bin/env bash
# Level C cells of the three utPLSQL commands (sourced by test/c/lib/job.sh, see its cell API): "Execute
# utPLSQL tests", "Execute utPLSQL test with current Package" and "Execute utPLSQL code coverage for
# current Package". A failing test makes the task fail, and the report shows it. Code coverage is the
# exception: its report has no test results.
# shellcheck disable=SC2034 # CELL_SETUP is read by run_cell (lib/job.sh)

UTPLSQL_RESULTS=tests/results

# prepare_suite [<expected value>] : demo_pkg and its test package, whose test expects 1 to be that value;
# no report of an earlier cell
prepare_suite() {
  local schema
  for schema in $(job_schemas); do
    remove_project_files "${UTPLSQL_RESULTS}/${schema}"_test_{console.log,junit.base64,junit.xml,coverage.base64,coverage.html} || return 1
  done
  install_app_file sources/packages/demo_pkg.pks sources/packages/demo_pkg.pkb tests/packages/test_demo_pkg.pks || return 1
  sed "s/to_equal(1)/to_equal(${1:-1})/" "${PROJECT_DIR}/$(app_file tests/packages/test_demo_pkg.pkb)" > "${STEPS_DIR}/test_demo_pkg.pkb" || return 1
  sql_as "${JOB_APP}" <<SQL || return 1
whenever sqlerror exit failure
@${STEPS_DIR}/test_demo_pkg.pkb
exit
SQL
  require_object "${JOB_APP}" demo_pkg "package body" VALID && require_object "${JOB_APP}" test_demo_pkg "package body" VALID
}

prepare_failing_suite() { prepare_suite 2; }

# the coverage of SINGLE names demo_broken_pkg too, whose body does not compile
prepare_coverage() {
  prepare_suite && install_app_file sources/packages/demo_broken_pkg.pks sources/packages/demo_broken_pkg.pkb
}

utplsql_report() {
  echo "${PROJECT_DIR}/${UTPLSQL_RESULTS}/$(lower "${JOB_APP}")_test_$1"
}

check_console_log_passed() {
  log_has "$(utplsql_report console.log)" "demo_pkg.run runs \[" && log_has "$(utplsql_report console.log)" "^1 tests, 0 failed, 0 errored"
}

check_console_log_failed() {
  log_has "$(utplsql_report console.log)" "Actual: 1 \(number\) was expected to equal: 2 \(number\)" \
    && log_has "$(utplsql_report console.log)" "^1 tests, 1 failed, 0 errored"
}

# every picked schema has its own console log, which names its connection
check_console_log_per_schema() {
  local schema
  for schema in $(job_schemas); do
    log_has "${PROJECT_DIR}/${UTPLSQL_RESULTS}/${schema}_test_console.log" "Executing tests on Connection .*${schema}\]?@" || return 1
  done
}

check_junit_passed() {
  log_has "$(utplsql_report junit.xml)" '<testsuites tests="1" .*failures="0" .*errors="0"' \
    && log_has "$(utplsql_report junit.xml)" '<testcase .*name="demo_pkg.run runs"'
}

check_junit_failed() {
  log_has "$(utplsql_report junit.xml)" '<testsuites tests="1" .*failures="1"' && log_has "$(utplsql_report junit.xml)" 'was expected to equal: 2'
}

# the HTML report of utPLSQL, complete and with the covered package
check_coverage_html() {
  log_has "$(utplsql_report coverage.html)" '<html' && log_has "$(utplsql_report coverage.html)" '</html>' \
    && log_has "$(utplsql_report coverage.html)" "$(upper "${JOB_APP}")\.DEMO_PKG"
}

# the data schema has its own password (dbFlux: Set Schema Password), so it connects without the proxy
set_data_password() {
  sql_as_system <<SQL
whenever sqlerror exit failure
alter user ${JOB_DATA} $1;
exit
SQL
}

prepare_suite_with_data_password() {
  prepare_suite && set_data_password 'identified by "snapshot-data-pwd"'
}

cleanup_suite() {
  drop_object "${JOB_APP}" package test_demo_pkg && drop_object "${JOB_APP}" package demo_broken_pkg
}

cells_utplsql() {
  local mode="${JOB_MODE}" tests="Execute utPLSQL tests" package="Execute utPLSQL test with current Package"
  local failed="^Tests failed on .*: 1 failed, 0 errored"
  # SQLNET-only commands
  [[ ${JOB_CONN} == "SQLNET" ]] || return 0

  CELL_SETUP=prepare_suite
  run_cell "executeTests.SQLNET.${mode}" "${tests}, ${mode}" "executeTests.SQLNET.${mode}" check_console_log_passed check_console_log_per_schema
  run_cell "executeTestPackage.SQLNET.${mode}" "${package}, ${mode}" "executeTestPackage.SQLNET.${mode}" check_console_log_passed
  if [[ ${JOB} == "sqlnet-single" ]]; then
    run_cell executeTests.SQLNET.html-report "${tests}, HTML Report" executeTests.SQLNET.html-report check_junit_passed
    run_cell executeTestPackage.SQLNET.html-report "${package}, HTML Report" executeTestPackage.SQLNET.html-report check_junit_passed
  fi
  if [[ ${JOB} == "sqlnet-multi" ]]; then
    CELL_SETUP=prepare_suite_with_data_password
    run_cell executeTests.SQLNET.dbFlux-MULTI "${tests}, MULTI, the data schema with its own password" \
      executeTests.SQLNET.dbFlux-MULTI check_console_log_passed check_console_log_per_schema
    CELL_SETUP=""
    cell_step executeTests.SQLNET.dbFlux-MULTI.cleanup "the data schema without a password" set_data_password "no authentication"
  fi

  CELL_SETUP=prepare_failing_suite
  run_cell_expecting "executeTests.SQLNET.${mode}.failing" "${tests}, ${mode}: a failing test fails the task" \
    "executeTests.SQLNET.${mode}" fail "${failed}" "" check_console_log_failed
  run_cell_expecting "executeTestPackage.SQLNET.${mode}.failing" "${package}, ${mode}: a failing test fails the task" \
    "executeTestPackage.SQLNET.${mode}" fail "${failed}" "" check_console_log_failed
  if [[ ${JOB} == "sqlnet-single" ]]; then
    run_cell_expecting executeTests.SQLNET.html-report.failing "${tests}, HTML Report: a failing test fails the task" \
      executeTests.SQLNET.html-report fail "${failed}" "" check_junit_failed
  fi

  CELL_SETUP=prepare_coverage
  run_cell "executeTestPackageWithCodeCoverage.SQLNET.${mode}" "Execute utPLSQL code coverage for current Package, ${mode}" \
    "executeTestPackageWithCodeCoverage.SQLNET.${mode}" check_coverage_html
  CELL_SETUP=""
  cell_step "utplsql.SQLNET.${mode}.cleanup" "drop the cell's objects" cleanup_suite
}
