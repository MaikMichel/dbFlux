#!/usr/bin/env bash
# Level C cells of "Compile current File" (sourced by test/c/lib/job.sh, see its cell API).
# The example cell of the harness; the other database cells follow in "Level C cases for every
# database cell" (#47).

check_demo_pkg_valid() {
  object_valid_since "${JOB_APP}" demo_pkg package
}

cells_compileFile() {
  case "${JOB}" in
    sqlnet-single)
      run_cell compileFile.SQLNET "Compile current File / SQLNET: demo_pkg.pks" compileFile.SQLNET check_demo_pkg_valid ;;
    rest-oauth|rest-token)
      skip_cell compileFile.REST "Compile current File / REST: demo_pkg.pks" \
        "rest_compile.sh sends no client token and underscore headers, which api_level 4 refuses: #30" ;;
    # MULTI and FLEX have no snapshot yet: "Levels A and B for the SQLNET database cells" (#43)
  esac
}
