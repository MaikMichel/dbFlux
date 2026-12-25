#!/usr/bin/env bash
# Level C cells of "Compile current File" (sourced by test/c/lib/job.sh, see its cell API): every
# sub-path of the command, each with the snapshot of its fixture project.
# shellcheck disable=SC2034 # CELL_PREPARE is read by run_cell (lib/job.sh)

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

#########################################
# db/_setup: the file runs as sys

SETUP_FILE=db/_setup/users/01_create_demo.sql
SETUP_ROLE=DEMO_SETUP_PROBE

drop_setup_role() {
  sql_as_system <<SQL
whenever sqlerror exit failure
begin
  for r in (select 1 from dba_roles where role = '${SETUP_ROLE}') loop
    execute immediate 'drop role ${SETUP_ROLE}';
  end loop;
end;
/
exit
SQL
}

# the path is the snapshot's; the project may have its own file there, which would recreate the schema
prepare_setup_file() {
  local file="${PROJECT_DIR}/${SETUP_FILE}"
  [[ ! -f "${file}" || -f "${STEPS_DIR}/setup-file.orig" ]] || cp "${file}" "${STEPS_DIR}/setup-file.orig" || return 1
  mkdir -p "$(dirname "${file}")" && echo "create role ${SETUP_ROLE};" > "${file}" && drop_setup_role
}

# the creator of a role is granted it with the admin option
check_role_created_by_sys() {
  local grantee
  grantee="$(query_as_system "select grantee from dba_role_privs where granted_role = '${SETUP_ROLE}' and admin_option = 'YES'")"
  echo "--- role ${SETUP_ROLE} was created by: ${grantee:-nobody}"
  [[ "${grantee}" == "SYS" ]]
}

cleanup_setup_file() {
  remove_project_files "${SETUP_FILE}"
  [[ ! -f "${STEPS_DIR}/setup-file.orig" ]] || mv "${STEPS_DIR}/setup-file.orig" "${PROJECT_DIR}/${SETUP_FILE}"
  drop_setup_role
}

#########################################
# reports/: the file runs in the schema its name holds

REPORT_FILE=reports/exports/demo_multi_data_export.sql

prepare_report_file() {
  mkdir -p "${PROJECT_DIR}/$(dirname "${REPORT_FILE}")" || return 1
  echo "create table demo_report_probe as select user as run_as from dual;" > "${PROJECT_DIR}/${REPORT_FILE}" || return 1
  drop_object "${JOB_DATA}" table demo_report_probe
}

check_report_ran_as_data() {
  local run_as
  run_as="$(query_as_system "select run_as from ${JOB_DATA}.demo_report_probe")"
  echo "--- ${REPORT_FILE} ran as: ${run_as:-nobody}"
  [[ "${run_as}" == "$(upper "${JOB_DATA}")" ]]
}

cleanup_report_file() {
  remove_project_files "${REPORT_FILE}"
  drop_object "${JOB_DATA}" table demo_report_probe
}

#########################################
# static and plugin files: the upload SQL file is the one level A recorded (test/snapshots/upload)

STATIC_JS=static/f18001/src/js/demo.js.sql
STATIC_CSS=static/f18001/src/css/demo.css.sql
STATIC_IMAGE=static/f18001/src/img/logo.svg.sql
PLUGIN_IMAGE=plugin/f18001/DEMO_PLUGIN/src/demo_plugin.png.sql
MISSING_APP_IMAGE=static/f18001/src/img/no_app.svg.sql

# as_apex <PL/SQL block> : runs the block as the app schema in the job's workspace, with the names of
# the APEX schema visible (as the upload template does); :app is the app id
as_apex() {
  sql_as "${JOB_APP}" <<SQL
whenever sqlerror exit failure
set define off
declare
  l_app_id       number := ${JOB_APP_ID};
  l_workspace_id number;
begin
  select workspace_id into l_workspace_id from apex_applications where application_id = l_app_id;
  apex_util.set_security_group_id(p_security_group_id => l_workspace_id);
  execute immediate 'alter session set current_schema=' || apex_application.g_flow_schema_owner;
  execute immediate q'~$1~' using l_app_id;
  commit;
end;
/
exit
SQL
}

# dist_file <file in src/> : where the script moves an uploaded file
dist_file() {
  echo "${1/\/src\///dist/}"
}

# put_upload <snapshot> <file> : the recorded upload SQL file next to its source, none in dist/
put_upload() {
  mkdir -p "${PROJECT_DIR}/$(dirname "$2")" || return 1
  cp "${DBFLUX}/test/snapshots/upload/$1.sql" "${PROJECT_DIR}/$2" || return 1
  remove_project_files "$(dist_file "$2")"
}

moved_to_dist() {
  echo "--- moved to $(dist_file "$1")"
  [[ -f "${PROJECT_DIR}/$(dist_file "$1")" && ! -f "${PROJECT_DIR}/$1" ]]
}

# blob_is <label> <content> <from ...> : exactly one row, and its file_content holds <content>
blob_is() {
  local result
  result="$(query_as_app "select count(*) || '/' || sum(sign(dbms_lob.instr(file_content, utl_raw.cast_to_raw(q'~$2~')))) from $3")"
  echo "--- $1: files/files with the expected content: ${result:-unreadable}"
  [[ "${result}" == "1/1" ]]
}

static_file_is() {
  blob_is "$1" "$2" "apex_application_static_files where application_id = ${JOB_APP_ID} and file_name = '$1'"
}

# a static file of the app with other content, which the cell has to replace
old_static_file() {
  as_apex "begin
    wwv_flow_api.create_app_static_file(p_flow_id => :app, p_file_name => '$1', p_mime_type => 'text/plain',
      p_file_charset => 'utf-8', p_file_content => utl_raw.cast_to_raw('old content'));
  end;"
}

prepare_static_js()    { put_upload compileFile.SQLNET.static-js "${STATIC_JS}" && old_static_file js/demo.js; }
prepare_static_css()   { put_upload compileFile.SQLNET.static-css "${STATIC_CSS}" && old_static_file css/demo.min.css; }
prepare_static_image() { put_upload compileFile.SQLNET.static-file "${STATIC_IMAGE}" && old_static_file img/logo.svg; }

# the contents are those level A uploads (src/test/helpers/compileCells.ts) and their minified versions
check_static_js_uploaded() {
  static_file_is js/demo.js 'var greeting = "Hello " + name;' \
    && static_file_is js/demo.min.js 'function demoGreeting(e){return"Hello "+e}' \
    && static_file_is js/demo.js.map '"version":3' \
    && moved_to_dist "${STATIC_JS}"
}

check_static_css_uploaded() {
  static_file_is css/demo.css 'margin: 0px;' \
    && static_file_is css/demo.min.css '.demo-region{color:red;margin:0}' \
    && moved_to_dist "${STATIC_CSS}"
}

check_static_image_uploaded() {
  static_file_is img/logo.svg '<svg xmlns="http://www.w3.org/2000/svg"/>' && moved_to_dist "${STATIC_IMAGE}"
}

# the plugin the file belongs to; the app of the overlay may already have it
install_demo_plugin() {
  [[ "$(query_as_app "select count(*) from apex_appl_plugins where application_id = ${JOB_APP_ID} and name = 'DEMO_PLUGIN'")" != "1" ]] || return 0
  as_apex "begin
    wwv_flow_imp.import_begin(p_version_yyyy_mm_dd => '2024.11.30', p_release => '24.2.1',
      p_default_workspace_id => apex_util.find_security_group_id('$(upper "${JOB_WORKSPACE}")'),
      p_default_application_id => :app, p_default_id_offset => 0, p_default_owner => '$(upper "${JOB_APP}")');
    wwv_flow_imp_shared.create_plugin(p_id => wwv_flow_imp.id(${JOB_APP_ID}0000000471), p_plugin_type => 'DYNAMIC ACTION',
      p_name => 'DEMO_PLUGIN', p_display_name => 'Demo Plugin', p_substitute_attributes => true);
    wwv_flow_imp.import_end;
  end;"
}

prepare_plugin_image() {
  put_upload compileFile.SQLNET.plugin-file "${PLUGIN_IMAGE}" || return 1
  install_demo_plugin || return 1
  as_apex "declare
    l_app number := :app;
  begin
    for p in (select plugin_id, (select plugin_file_id from apex_appl_plugin_files f
                                  where f.plugin_id = p.plugin_id and f.file_name = 'demo_plugin.png') file_id
                from apex_appl_plugins p where application_id = l_app and name = 'DEMO_PLUGIN') loop
      wwv_flow_imp_shared.create_plugin_file(p_id => p.file_id, p_flow_id => l_app, p_plugin_id => p.plugin_id,
        p_file_name => 'demo_plugin.png', p_mime_type => 'image/png', p_file_charset => 'utf-8',
        p_file_content => utl_raw.cast_to_raw('old content'));
    end loop;
  end;"
}

check_plugin_image_uploaded() {
  blob_is demo_plugin.png PNGDATA \
    "apex_appl_plugin_files where application_id = ${JOB_APP_ID} and plugin_name = 'DEMO_PLUGIN' and file_name = 'demo_plugin.png'" \
    && moved_to_dist "${PLUGIN_IMAGE}"
}

# an upload for an app that is not there: the command fails and the upload SQL file stays in src/
prepare_missing_app_upload() {
  put_upload compileFile.SQLNET.static-file "${MISSING_APP_IMAGE}" || return 1
  sed -i "s/'18001'/'18999'/g" "${PROJECT_DIR}/${MISSING_APP_IMAGE}"
}

check_failed_upload_stays() {
  [[ -f "${PROJECT_DIR}/${MISSING_APP_IMAGE}" ]] || { echo "${MISSING_APP_IMAGE} was moved to dist"; return 1; }
}

# the overlay's app again, without the uploads, for the cells that follow
cleanup_uploads() {
  local file
  for file in "${STATIC_JS}" "${STATIC_CSS}" "${STATIC_IMAGE}" "${PLUGIN_IMAGE}" "${MISSING_APP_IMAGE}"; do
    remove_project_files "${file}" "$(dist_file "${file}")" || return 1
  done
  step_install_app_and_module
}

#########################################

prepare_drop_demo_pkg() {
  drop_object "${JOB_APP}" package demo_pkg
}

prepare_broken_spec() {
  drop_object "${JOB_APP}" package demo_broken_pkg && install_app_file sources/packages/demo_broken_pkg.pks
}

# cell_problem_line <id> <title> <snapshot> : a compile error is a problem line, not a failed task
cell_problem_line() {
  local id=$1 title=$2 snapshot=$3 broken
  broken="$(app_file sources/packages/demo_broken_pkg.pkb)"
  CELL_PREPARE=prepare_broken_spec
  run_cell_expecting "${id}" "${title}: demo_broken_pkg.pkb shows its problem line" \
    "${snapshot}" ok "^ERROR PLS-00103 ${broken}:5:[0-9]+ .*\"END\"" \
    "DBFLOW_FILE=${PROJECT_DIR}/${broken} DBFLOW_WSPACE=${broken}" check_demo_broken_pkg_invalid
  CELL_PREPARE=""
  cell_step "${id}.cleanup" "drop demo_broken_pkg" drop_object "${JOB_APP}" package demo_broken_pkg
}

cells_compileFile() {
  local sqlnet="Compile current File / SQLNET" rest="Compile current File / REST"
  CELL_PREPARE=prepare_drop_demo_pkg
  case "${JOB}" in
    sqlnet-single)
      run_cell compileFile.SQLNET "${sqlnet}: demo_pkg.pks" compileFile.SQLNET check_demo_pkg_valid
      run_cell compileFile.SQLNET.dbFlux-single "${sqlnet}: demo_pkg.pks of a dbFlux project" compileFile.SQLNET.dbFlux-single check_demo_pkg_valid
      cell_problem_line compileFile.SQLNET.problems "${sqlnet}" compileFile.SQLNET

      CELL_PREPARE=prepare_setup_file
      run_cell compileFile.SQLNET.setup "${sqlnet}: a file in db/_setup" compileFile.SQLNET.setup check_role_created_by_sys
      cell_step compileFile.SQLNET.setup.cleanup "restore db/_setup" cleanup_setup_file

      CELL_PREPARE=prepare_static_js
      run_cell compileFile.SQLNET.static-js "${sqlnet}: static JavaScript" compileFile.SQLNET.static-js check_static_js_uploaded
      CELL_PREPARE=prepare_static_css
      run_cell compileFile.SQLNET.static-css "${sqlnet}: static CSS" compileFile.SQLNET.static-css check_static_css_uploaded
      CELL_PREPARE=prepare_static_image
      run_cell compileFile.SQLNET.static-file "${sqlnet}: static image" compileFile.SQLNET.static-file check_static_image_uploaded
      CELL_PREPARE=prepare_plugin_image
      run_cell compileFile.SQLNET.plugin-file "${sqlnet}: plugin file" compileFile.SQLNET.plugin-file check_plugin_image_uploaded
      CELL_PREPARE=prepare_missing_app_upload
      run_cell_expecting compileFile.SQLNET.missing-app "${sqlnet}: an upload for a missing app fails" \
        compileFile.SQLNET.static-file fail "ORA-01403" \
        "DBFLOW_FILE=${PROJECT_DIR}/${MISSING_APP_IMAGE} DBFLOW_WSPACE=${MISSING_APP_IMAGE%.sql}" check_failed_upload_stays
      cell_step compileFile.SQLNET.uploads.cleanup "install the overlay's app again" cleanup_uploads ;;
    sqlnet-multi)
      run_cell compileFile.SQLNET.multi "${sqlnet}, MULTI: demo_pkg.pks" compileFile.SQLNET.multi check_demo_pkg_valid
      cell_problem_line compileFile.SQLNET.multi.problems "${sqlnet}, MULTI" compileFile.SQLNET.multi
      CELL_PREPARE=prepare_report_file
      run_cell compileFile.SQLNET.report "${sqlnet}: a SQL file in reports/" compileFile.SQLNET.report check_report_ran_as_data
      cell_step compileFile.SQLNET.report.cleanup "drop the report's table" cleanup_report_file ;;
    sqlnet-flex)
      run_cell compileFile.SQLNET.flex "${sqlnet}, FLEX: demo_pkg.pks" compileFile.SQLNET.flex check_demo_pkg_valid
      cell_problem_line compileFile.SQLNET.flex.problems "${sqlnet}, FLEX" compileFile.SQLNET.flex ;;
    rest-oauth|rest-token)
      run_cell compileFile.REST "${rest}: demo_pkg.pks" compileFile.REST check_demo_pkg_valid
      cell_problem_line compileFile.REST.problems "${rest}" compileFile.REST
      run_cell_expecting compileFile.REST.wrong-token "${rest}: a wrong client token fails with the server's message" \
        compileFile.REST fail "^ERROR HTTP-401 .*Invalid or missing x-dbflow-token header" \
        "DBFLOW_REST_CLIENT_TOKEN=wrong-client-token" ;;
  esac
  CELL_PREPARE=""
}
