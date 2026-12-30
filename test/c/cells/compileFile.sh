#!/usr/bin/env bash
# Level C cells of "Compile current File" (sourced by test/c/lib/job.sh, see its cell API): every
# sub-path of the command, each with the snapshot of its fixture project.
# shellcheck disable=SC2034 # CELL_SETUP is read by run_cell (lib/job.sh)

check_demo_pkg_valid() {
  object_is VALID/NEW "${JOB_APP}" demo_pkg package
}

# the broken body is stored (INVALID) with the error the cell shows as a problem line
check_demo_broken_pkg_invalid() {
  object_is INVALID/NEW "${JOB_APP}" demo_broken_pkg "package body"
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
# the setup scripts of the dbFlux configuration panel: the files are the ones level A recorded
# (test/snapshots/setup/<mode>). They create users and a workspace of their own, dbflux_probe*

SETUP_SCRIPTS="${JOB_MODE}"
SETUP_SCRIPTS_PWD="Pr0be&<^'1"

sql_as_sys() {
  sqlplus -s -L "sys/${DB_SYS_PWD}@${DB_TNS} as sysdba"
}

prepare_setup_scripts() {
  local folder="${PROJECT_DIR}/db/_setup"
  if [[ -d "${folder}" && ! -d "${STEPS_DIR}/setup.orig" ]]; then
    cp -R "${folder}" "${STEPS_DIR}/setup.orig" || return 1
  fi
  mkdir -p "${folder}" && cp -R "${DBFLUX}/test/snapshots/setup/${SETUP_SCRIPTS}/." "${folder}/"
}

check_setup_scripts() {
  local user=dbflux_probe logon=dbflux_probe result
  [[ ${SETUP_SCRIPTS} == "SINGLE" ]] || { user=dbflux_probe_app; logon="dbflux_probe_depl[dbflux_probe_app]"; }
  result="$(printf 'set heading off feedback off pagesize 0\nselect lower(user) from dual;\nexit\n' \
    | sqlplus -s -L "${logon}/\"${SETUP_SCRIPTS_PWD}\"@${DB_TNS}" | tr -d '[:space:]')"
  echo "--- ${logon} is connected as: ${result}"
  [[ "${result}" == "${user}" ]] || return 1
  result="$(query_as_system "select count(*) from apex_workspaces where workspace = 'DBFLUX_PROBE'")"
  echo "--- workspaces DBFLUX_PROBE: ${result}"
  [[ "${result}" == "1" ]]
}

cleanup_setup_scripts() {
  local file
  while IFS= read -r file; do
    remove_project_files "db/_setup/${file}" || return 1
  done < <(cd "${DBFLUX}/test/snapshots/setup/${SETUP_SCRIPTS}" && find . -type f | sed 's|^[.]/||')
  [[ ! -d "${STEPS_DIR}/setup.orig" ]] || cp -R "${STEPS_DIR}/setup.orig/." "${PROJECT_DIR}/db/_setup/" || return 1
  sql_as_sys <<'SQL'
whenever sqlerror exit failure
begin
  for w in (select workspace from apex_workspaces where workspace = 'DBFLUX_PROBE') loop
    apex_instance_admin.remove_workspace(w.workspace, 'N', 'N');
  end loop;
  commit;
  for u in (select username from dba_users where username like 'DBFLUX\_PROBE%' escape '\') loop
    execute immediate 'drop user ' || u.username || ' cascade';
  end loop;
end;
/
exit
SQL
}

# the second client finds the users and the workspace of the first one
cells_setup_scripts() {
  CELL_SETUP=prepare_setup_scripts
  run_cell_expecting compileFile.SQLNET.setup-scripts "$1: db/_setup/install.sql of the dbFlux panel, ${SETUP_SCRIPTS}" \
    compileFile.SQLNET.setup ok "SCHEMA CREATION: dbflux_probe" \
    "DBFLOW_FILE=${PROJECT_DIR}/db/_setup/install.sql DBFLOW_WSPACE=db/_setup/install.sql" check_setup_scripts
  CELL_SETUP=""
  cell_step compileFile.SQLNET.setup-scripts.cleanup "drop the users and the workspace of the setup scripts" cleanup_setup_scripts
}

#########################################
# reports/: the file runs in the schema its name holds

# the names the snapshots hold: MULTI names its data schema, REST its only schema
REPORT_FILE=reports/exports/demo_multi_data_export.sql
[[ ${JOB_CONN} != "REST" ]] || REPORT_FILE=reports/exports/demo_export.sql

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

# the application of the overlay below apex/, static/ and plugin/; FLEX has schema and workspace folders
STATIC_SRC="$(overlay_target static/f__APPID__)/src"
STATIC_JS="${STATIC_SRC}/js/demo.js.sql"
STATIC_CSS="${STATIC_SRC}/css/demo.css.sql"
STATIC_IMAGE="${STATIC_SRC}/img/logo.svg.sql"
MISSING_APP_IMAGE="${STATIC_SRC}/img/no_app.svg.sql"
PLUGIN_IMAGE="$(overlay_target plugin/f__APPID__)/DEMO_PLUGIN/src/demo_plugin.png.sql"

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

# put_upload <snapshot> <file> : the recorded upload SQL file next to its source, none in dist/. A REST
# job has its own app, the recorded files of SQLNET are the ones its command writes too (level A)
put_upload() {
  mkdir -p "${PROJECT_DIR}/$(dirname "$2")" || return 1
  local recorded="${DBFLUX}/test/snapshots/upload/$1.sql"
  [[ ${JOB_CONN} != "REST" ]] || grep -q "'18001'" "${recorded}" || { echo "no app 18001 in ${recorded}"; return 1; }
  sed "s/'18001'/'${JOB_APP_ID}'/g" "${recorded}" > "${PROJECT_DIR}/$2" || return 1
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

# FLEX has its own recorded files
FLEX_SUFFIX=""
[[ ${JOB_MODE} != "FLEX" ]] || FLEX_SUFFIX="-flex"

prepare_static_js()    { put_upload compileFile.SQLNET.static-js "${STATIC_JS}" && old_static_file js/demo.js; }
prepare_static_css()   { put_upload compileFile.SQLNET.static-css "${STATIC_CSS}" && old_static_file css/demo.min.css; }
prepare_static_image() { put_upload "compileFile.SQLNET.static-file${FLEX_SUFFIX}" "${STATIC_IMAGE}" && old_static_file img/logo.svg; }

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

# DEMO_PLUGIN is in the overlay's app
prepare_plugin_image() {
  put_upload "compileFile.SQLNET.plugin-file${FLEX_SUFFIX}" "${PLUGIN_IMAGE}" || return 1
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

# what the command writes for the plugin folder demo_plugin: APEX has the name in upper case
prepare_plugin_image_lowercase() {
  prepare_plugin_image && sed -i "s/DEMO_PLUGIN/demo_plugin/g" "${PROJECT_DIR}/${PLUGIN_IMAGE}" \
    && grep "upper('demo_plugin')" "${PROJECT_DIR}/${PLUGIN_IMAGE}"
}

check_plugin_image_uploaded() {
  blob_is demo_plugin.png PNGDATA \
    "apex_appl_plugin_files where application_id = ${JOB_APP_ID} and plugin_name = 'DEMO_PLUGIN' and file_name = 'demo_plugin.png'" \
    && moved_to_dist "${PLUGIN_IMAGE}"
}

# an upload for an app that is not there: the command fails and the upload SQL file stays in src/
prepare_missing_app_upload() {
  put_upload compileFile.SQLNET.static-file "${MISSING_APP_IMAGE}" || return 1
  sed -i "s/'${JOB_APP_ID}'/'18999'/g" "${PROJECT_DIR}/${MISSING_APP_IMAGE}"
}

check_failed_upload_stays() {
  [[ -f "${PROJECT_DIR}/${MISSING_APP_IMAGE}" ]] || { echo "${MISSING_APP_IMAGE} was moved to dist"; return 1; }
}

#########################################
# apex/.../install.sql: imports the application into the target application ID

INSTALL_OTHER_ID=$((JOB_APP_ID + 800))

prepare_no_app() {
  remove_app "${JOB_APP_ID}" && remove_app "${INSTALL_OTHER_ID}"
}

check_installed_as_other_app() {
  local apps
  apps="$(query_as_system "select listagg(application_id || '/' || workspace, ',') within group (order by application_id)
    from apex_applications where application_id in (${JOB_APP_ID}, ${INSTALL_OTHER_ID})")"
  echo "--- applications: ${apps:-none}, expected ${INSTALL_OTHER_ID} only"
  [[ "${apps}" == "${INSTALL_OTHER_ID}/$(upper "${JOB_WORKSPACE}")" ]]
}

#########################################
# the overlay's app and module again, without the uploads, for the cells that follow
cleanup_uploads() {
  local file
  for file in "${STATIC_JS}" "${STATIC_CSS}" "${STATIC_IMAGE}" "${PLUGIN_IMAGE}" "${MISSING_APP_IMAGE}"; do
    remove_project_files "${file}" "$(dist_file "${file}")" || return 1
  done
  remove_app "${INSTALL_OTHER_ID}" && step_install_app_and_module
}

# the cells of the application and its files that every project mode has
cells_compileFile_app() {
  local prefix=$1 title=$2
  CELL_SETUP=drop_rest_module
  run_cell "${prefix}rest-module${FLEX_SUFFIX}" "${title}: a REST module" "${prefix}rest-module${FLEX_SUFFIX}" rest_module_installed
  CELL_SETUP=prepare_no_app
  run_cell "${prefix}install${FLEX_SUFFIX}" "${title}: install.sql of an application" "${prefix}install${FLEX_SUFFIX}" fixture_app_installed
  CELL_SETUP=prepare_plugin_image
  run_cell "${prefix}plugin-file${FLEX_SUFFIX}" "${title}: plugin file" "${prefix}plugin-file${FLEX_SUFFIX}" check_plugin_image_uploaded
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
  CELL_SETUP=prepare_broken_spec
  run_cell_expecting "${id}" "${title}: demo_broken_pkg.pkb shows its problem line" \
    "${snapshot}" ok "$(syntax_error_line "${broken}")" \
    "DBFLOW_FILE=${PROJECT_DIR}/${broken} DBFLOW_WSPACE=${broken}" check_demo_broken_pkg_invalid
  CELL_SETUP=""
  cell_step "${id}.cleanup" "drop demo_broken_pkg" drop_object "${JOB_APP}" package demo_broken_pkg
}

MISSING_INCLUDE_FILE=dist/level_c_missing_include.sql

prepare_missing_include() {
  mkdir -p "${PROJECT_DIR}/dist" || return 1
  printf 'prompt level C: before\n@dist/level_c_not_there.sql\nprompt level C: after\n' > "${PROJECT_DIR}/${MISSING_INCLUDE_FILE}"
}

# the client stops at the missing file, and the output names it
check_stopped_at_missing_include() {
  log_has "${CELL_LOG}" "level C: before" || return 1
  if grep -q "level C: after" "${CELL_LOG}"; then
    echo "the file went on after the missing include"
    return 1
  fi
}

ORA_256_FILE=dist/level_c_ora_256.sql

# the number is a multiple of 256: as sql.sqlcode the OS would cut it to exit code 0 (#145)
prepare_ora_256() {
  mkdir -p "${PROJECT_DIR}/dist" || return 1
  printf "prompt level C: before\nexec raise_application_error(-20480, 'level C')\nprompt level C: after\n" > "${PROJECT_DIR}/${ORA_256_FILE}"
}

check_stopped_at_ora_256() {
  log_has "${CELL_LOG}" "level C: before" || return 1
  if grep -q "level C: after" "${CELL_LOG}"; then
    echo "the file went on after the error"
    return 1
  fi
}

cells_compileFile() {
  local sqlnet="Compile current File / SQLNET" rest="Compile current File / REST"
  CELL_SETUP=prepare_drop_demo_pkg
  case "${JOB}" in
    sqlnet-single)
      run_cell compileFile.SQLNET "${sqlnet}: demo_pkg.pks" compileFile.SQLNET check_demo_pkg_valid
      run_cell compileFile.SQLNET.dbFlux-single "${sqlnet}: demo_pkg.pks of a dbFlux project" compileFile.SQLNET.dbFlux-single check_demo_pkg_valid
      cell_problem_line compileFile.SQLNET.problems "${sqlnet}" compileFile.SQLNET

      CELL_SETUP=prepare_missing_include
      run_cell_expecting compileFile.SQLNET.missing-include "${sqlnet}: a missing file included with @ fails" \
        compileFile.SQLNET fail "level_c_not_there\.sql" \
        "DBFLOW_FILE=${PROJECT_DIR}/${MISSING_INCLUDE_FILE} DBFLOW_WSPACE=${MISSING_INCLUDE_FILE}" check_stopped_at_missing_include
      CELL_SETUP=""
      cell_step compileFile.SQLNET.missing-include.cleanup "remove the file" remove_project_files "${MISSING_INCLUDE_FILE}"

      CELL_SETUP=prepare_ora_256
      run_cell_expecting compileFile.SQLNET.ora-256 "${sqlnet}: an ORA number that is a multiple of 256 fails" \
        compileFile.SQLNET fail "ORA-20480" \
        "DBFLOW_FILE=${PROJECT_DIR}/${ORA_256_FILE} DBFLOW_WSPACE=${ORA_256_FILE}" check_stopped_at_ora_256
      CELL_SETUP=""
      cell_step compileFile.SQLNET.ora-256.cleanup "remove the file" remove_project_files "${ORA_256_FILE}"

      CELL_SETUP=prepare_setup_file
      run_cell compileFile.SQLNET.setup "${sqlnet}: a file in db/_setup" compileFile.SQLNET.setup check_role_created_by_sys
      cell_step compileFile.SQLNET.setup.cleanup "restore db/_setup" cleanup_setup_file
      cells_setup_scripts "${sqlnet}"

      cells_compileFile_app compileFile.SQLNET. "${sqlnet}"
      CELL_SETUP=prepare_plugin_image_lowercase
      run_cell compileFile.SQLNET.plugin-file.lowercase "${sqlnet}: plugin file in the folder demo_plugin" compileFile.SQLNET.plugin-file check_plugin_image_uploaded
      CELL_SETUP=prepare_static_js
      run_cell compileFile.SQLNET.static-js "${sqlnet}: static JavaScript" compileFile.SQLNET.static-js check_static_js_uploaded
      CELL_SETUP=prepare_static_css
      run_cell compileFile.SQLNET.static-css "${sqlnet}: static CSS" compileFile.SQLNET.static-css check_static_css_uploaded
      CELL_SETUP=prepare_static_image
      run_cell compileFile.SQLNET.static-file "${sqlnet}: static image" compileFile.SQLNET.static-file check_static_image_uploaded
      CELL_SETUP=prepare_missing_app_upload
      run_cell_expecting compileFile.SQLNET.missing-app "${sqlnet}: an upload for a missing app fails" \
        compileFile.SQLNET.static-file fail "ORA-01403" \
        "DBFLOW_FILE=${PROJECT_DIR}/${MISSING_APP_IMAGE} DBFLOW_WSPACE=${MISSING_APP_IMAGE%.sql}" check_failed_upload_stays
      CELL_SETUP=prepare_no_app
      run_cell_expecting compileFile.SQLNET.install.other-id "${sqlnet}: install.sql into another application ID" \
        compileFile.SQLNET.install ok "Successful" "DBFLOW_TARGET_APP_ID=${INSTALL_OTHER_ID}" check_installed_as_other_app
      cell_step compileFile.SQLNET.uploads.cleanup "install the overlay's app again" cleanup_uploads ;;
    sqlnet-multi)
      run_cell compileFile.SQLNET.multi "${sqlnet}, MULTI: demo_pkg.pks" compileFile.SQLNET.multi check_demo_pkg_valid
      cell_problem_line compileFile.SQLNET.multi.problems "${sqlnet}, MULTI" compileFile.SQLNET.multi
      CELL_SETUP=prepare_report_file
      run_cell compileFile.SQLNET.report "${sqlnet}: a SQL file in reports/" compileFile.SQLNET.report check_report_ran_as_data
      cell_step compileFile.SQLNET.report.cleanup "drop the report's table" cleanup_report_file
      cells_setup_scripts "${sqlnet}, MULTI" ;;
    sqlnet-flex)
      run_cell compileFile.SQLNET.flex "${sqlnet}, FLEX: demo_pkg.pks" compileFile.SQLNET.flex check_demo_pkg_valid
      cell_problem_line compileFile.SQLNET.flex.problems "${sqlnet}, FLEX" compileFile.SQLNET.flex
      cells_compileFile_app compileFile.SQLNET. "${sqlnet}, FLEX"
      CELL_SETUP=prepare_static_image
      run_cell compileFile.SQLNET.static-file-flex "${sqlnet}, FLEX: static image" compileFile.SQLNET.static-file-flex check_static_image_uploaded
      cell_step compileFile.SQLNET.flex.uploads.cleanup "install the overlay's app again" cleanup_uploads ;;
    rest-oauth|rest-token)
      run_cell compileFile.REST "${rest}: demo_pkg.pks" compileFile.REST check_demo_pkg_valid
      cell_problem_line compileFile.REST.problems "${rest}" compileFile.REST
      run_cell_expecting compileFile.REST.wrong-token "${rest}: a wrong client token fails with the server's message" \
        compileFile.REST fail "^ERROR HTTP-401 .*Invalid or missing x-dbflow-token header" \
        "DBFLOW_REST_CLIENT_TOKEN=wrong-client-token"

      cells_compileFile_app compileFile.REST. "${rest}"
      CELL_SETUP=prepare_static_js
      run_cell compileFile.REST.static-js "${rest}: static JavaScript" compileFile.REST.static-js check_static_js_uploaded
      CELL_SETUP=prepare_missing_app_upload
      run_cell_expecting compileFile.REST.missing-app "${rest}: an upload for a missing app fails" \
        compileFile.REST.static-js fail "^ERROR ORA-01403" \
        "DBFLOW_FILE=${PROJECT_DIR}/${MISSING_APP_IMAGE} DBFLOW_WSPACE=${MISSING_APP_IMAGE%.sql}" check_failed_upload_stays
      # after the uploads, which change the schema of their session: what runs in REST_APP_SCHEMA still does
      CELL_SETUP=prepare_report_file
      run_cell compileFile.REST.report "${rest}: a SQL file in reports/" compileFile.REST.report check_report_ran_as_data
      cell_step compileFile.REST.report.cleanup "drop the report's table" cleanup_report_file
      cell_step compileFile.REST.uploads.cleanup "install the overlay's app again" cleanup_uploads ;;
  esac
  CELL_SETUP=""
}
