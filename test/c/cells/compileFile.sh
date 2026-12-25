#!/usr/bin/env bash
# Level C cells of "Compile current File" (sourced by test/c/lib/job.sh, see its cell API).
# The example cell of the harness; the other database cells follow in "Level C cases for every
# database cell" (#47).

check_demo_pkg_valid() {
  object_valid_since "${JOB_APP}" demo_pkg package
}

# the broken body is stored (INVALID) with the error the cell shows as a problem line
check_demo_broken_pkg_invalid() {
  local status
  status="$(query_as_system "select status || '/' || case when last_ddl_time >= to_date('${CELL_STARTED}', 'YYYYMMDDHH24MISS') then 'NEW' else 'OLD' end
    from dba_objects where owner = upper('${JOB_APP}') and object_name = 'DEMO_BROKEN_PKG' and object_type = 'PACKAGE BODY'")"
  echo "--- ${JOB_APP}.demo_broken_pkg (package body): ${status:-missing}"
  [[ "${status}" == "INVALID/NEW" ]]
}

cells_compileFile() {
  local broken=db/demo/sources/packages/demo_broken_pkg.pkb
  case "${JOB}" in
    sqlnet-single)
      run_cell compileFile.SQLNET "Compile current File / SQLNET: demo_pkg.pks" compileFile.SQLNET check_demo_pkg_valid ;;
    rest-oauth|rest-token)
      run_cell compileFile.REST "Compile current File / REST: demo_pkg.pks" compileFile.REST check_demo_pkg_valid
      # a compile error is a problem line, not a failed task (like SQLNET)
      run_cell_expecting compileFile.REST.problems "Compile current File / REST: demo_broken_pkg.pkb shows its problem line" \
        compileFile.REST ok "^ERROR PLS-00103 ${broken}:5:[0-9]+ Encountered the symbol" \
        "DBFLOW_FILE=${PROJECT_DIR}/${broken} DBFLOW_WSPACE=${broken}" check_demo_broken_pkg_invalid
      run_cell_expecting compileFile.REST.wrong-token "Compile current File / REST: a wrong client token fails with the server's message" \
        compileFile.REST fail "^ERROR HTTP-401 .*Invalid or missing x-dbflow-token header" \
        "DBFLOW_REST_CLIENT_TOKEN=wrong-client-token" ;;
    # MULTI and FLEX have no snapshot yet: "Levels A and B for the SQLNET database cells" (#43)
  esac
}
