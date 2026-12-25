#!/usr/bin/env bash
# Level C cells of the export commands and "Remove Static Application File" (sourced by
# test/c/lib/job.sh, see its cell API): the snapshots <cell>.SQLNET.<MODE> and <cell>.REST.
#
# Each cell has a prepare_<cell> (CELL_PREPARE), which runs before every client and replaces the
# files the command writes with stale ones, and a check_<cell>. What the DB holds differs from the
# project's own files ("... in the DB"), so only a real export passes.
#
# cells_exports keeps a copy of the overlay folders and gives them back, with the DB objects, at the
# end: the cells after it find the project and the DB as they were.
#
# shellcheck disable=SC2034 # CELL_PREPARE and CELLS_RC are read by job.sh

EXPORTS_STALE="stale: the export did not write this file"
EXPORTS_TOPS="apex static plugin rest db"

exports_paths() {
  EXPORTS_SAVED="${WORK}/exports-saved"
  EXPORTS_APP="$(overlay_target apex/f__APPID__)"
  EXPORTS_STATIC="$(overlay_target static/f__APPID__)"
  EXPORTS_PLUGIN="$(overlay_target plugin/f__APPID__)/DEMO_PLUGIN"
  EXPORTS_REST="$(overlay_target rest/modules/demo)"
  EXPORTS_DB="db/${JOB_LAYOUT[2]}"
}

#########################################
# helpers

# exports_stale <file>... : replaces each file of the project with a stale one
exports_stale() {
  local file
  for file in "$@"; do
    mkdir -p "$(dirname "${PROJECT_DIR}/${file}")" && echo "${EXPORTS_STALE}" > "${PROJECT_DIR}/${file}" || return 1
  done
}

# file_has <file> <fixed text>... : the exported file of the project holds each text (case ignored)
file_has() {
  local file=$1 text
  shift
  [[ -f "${PROJECT_DIR}/${file}" ]] || { echo "${file}: not written"; return 1; }
  for text in "${EXPORTS_STALE}" "$@"; do
    if grep -qiF -- "${text}" "${PROJECT_DIR}/${file}"; then
      [[ "${text}" != "${EXPORTS_STALE}" ]] || { echo "${file}: still the stale file"; return 1; }
    elif [[ "${text}" != "${EXPORTS_STALE}" ]]; then
      echo "${file} has no '${text}':"
      head -n 40 "${PROJECT_DIR}/${file}"
      return 1
    fi
  done
  echo "--- ${file}: ok"
}

# file_is <file> <line> : the exported file is exactly this line, byte by byte
file_is() {
  [[ -f "${PROJECT_DIR}/$1" ]] || { echo "$1: not written"; return 1; }
  diff <(echo "$2") "${PROJECT_DIR}/$1" || return 1
  echo "--- $1: ok"
}

# folder_is <folder> <file>... : the folder holds these files and no other
folder_is() {
  local folder=$1
  shift
  diff <(printf '%s\n' "$@" | LC_ALL=C sort) <(cd "${PROJECT_DIR}/${folder}" && find . -type f | sed 's#^\./##' | LC_ALL=C sort) || {
    echo "${folder} does not hold exactly the files of the export (< expected, > found)"
    return 1
  }
}

# no_leftovers <folder> : no backup, archive or client file of the export is left in the folder
no_leftovers() {
  local left
  left="$(cd "${PROJECT_DIR}/$1" && find . -name '*_bck' -o -name '*.zip' -o -name '*.base64' -o -name 'history.log' -o -name "f${JOB_APP_ID}.sql")"
  [[ -z "${left}" ]] || { echo "left in $1: ${left}"; return 1; }
}

# static_files_in_db : the names of the app's static files, sorted, separated by commas
static_files_in_db() {
  query_as_system "select listagg(file_name, ',') within group (order by file_name)
    from apex_application_static_files where application_id = ${JOB_APP_ID}"
}

# reset_static_files : the app's static files in the DB are the ones of the fixture, whatever the
# cells before left: all are removed, then the fixture's are imported as components
reset_static_files() {
  sql_as_app <<SQL || return 1
whenever sqlerror exit failure
begin
  for app in (select workspace_id from apex_applications where application_id = ${JOB_APP_ID}) loop
    apex_util.set_security_group_id(app.workspace_id);
  end loop;
  execute immediate 'alter session set current_schema=' || apex_application.g_flow_schema_owner;
  for f in (select application_file_id id from apex_application_static_files where application_id = ${JOB_APP_ID}) loop
    wwv_flow_api.remove_app_static_file(p_id => f.id, p_flow_id => ${JOB_APP_ID});
  end loop;
  commit;
end;
/
exit
SQL
  (cd "${EXPORTS_SAVED}/${EXPORTS_APP}/application" && sql_as_app <<SQL
whenever sqlerror exit failure
begin
  apex_application_install.set_workspace(upper('${JOB_WORKSPACE}'));
  apex_application_install.set_application_id(${JOB_APP_ID});
  apex_application_install.set_schema(upper('${JOB_APP}'));
end;
/
@set_environment.sql
@shared_components/files/js_demo_js.sql
@shared_components/files/js_demo_min_js.sql
@shared_components/files/js_demo_js_map.sql
@shared_components/files/css_demo_css.sql
@end_environment.sql
exit
SQL
  ) || return 1
  [[ "$(static_files_in_db)" == "css/demo.css,js/demo.js,js/demo.js.map,js/demo.min.js" ]] || {
    echo "static files in the DB: $(static_files_in_db)"
    return 1
  }
}

# run_as_app <file> : runs a file as the app schema, fails on the first error (no compile errors)
run_as_app() {
  sql_as_app <<SQL
whenever sqlerror exit failure
set define off
@$1
exit
SQL
}

#########################################
# the project and the DB around the cells

# exports_begin : saves the overlay folders and creates the objects the schema export must find
exports_begin() {
  local top
  rm -rf "${EXPORTS_SAVED}"
  mkdir -p "${EXPORTS_SAVED}" || return 1
  for top in ${EXPORTS_TOPS}; do
    cp -a "${PROJECT_DIR}/${top}" "${EXPORTS_SAVED}/" || return 1
  done
  run_as_app "${EXPORTS_SAVED}/${EXPORTS_DB}/tests/packages/test_demo_pkg.pks" || return 1
  sql_as_app <<'SQL'
whenever sqlerror exit failure
create table demo_export_item (
  id     number not null,
  code   varchar2(20 char),
  parent number,
  constraint demo_export_item_pk primary key (id),
  constraint demo_export_item_uk unique (code),
  constraint demo_export_item_fk foreign key (parent) references demo_export_item (id),
  constraint demo_export_item_ck check (code = upper(code))
);
comment on table demo_export_item is 'exported by level C';
create index demo_export_item_idx on demo_export_item (parent);
create sequence demo_export_seq;
create view demo_export_v as select id, code from demo_export_item;
grant select on demo_export_v to public;
create synonym demo_export_syn for demo_export_item;
create type demo_export_t as object (id number);
/
create function demo_export_f return number is
begin
  return 1;
end demo_export_f;
/
create procedure demo_export_p is
begin
  null;
end demo_export_p;
/
create trigger demo_export_trg before insert on demo_export_item for each row
begin
  :new.id := demo_export_seq.nextval;
end demo_export_trg;
/
exit
SQL
}

exports_end() {
  local top rc=0
  reset_static_files || rc=1
  for top in ${EXPORTS_TOPS}; do
    rm -rf "${PROJECT_DIR:?}/${top}" && cp -a "${EXPORTS_SAVED}/${top}" "${PROJECT_DIR}/" || rc=1
  done
  run_as_app "${PROJECT_DIR}/${EXPORTS_DB}/sources/packages/demo_pkg.pks" || rc=1
  run_as_app "${PROJECT_DIR}/${EXPORTS_DB}/sources/packages/demo_pkg.pkb" || rc=1
  run_as_app "${PROJECT_DIR}/${EXPORTS_REST}/demo.module.sql" || rc=1
  sql_as_app <<'SQL' || rc=1
whenever sqlerror exit failure
drop synonym demo_export_syn;
drop view demo_export_v;
drop table demo_export_item purge;
drop sequence demo_export_seq;
drop function demo_export_f;
drop procedure demo_export_p;
drop type demo_export_t;
exit
SQL
  return "${rc}"
}

#########################################
# Export APEX Application

prepare_exportAPEX() {
  rm -rf "${PROJECT_DIR:?}/${EXPORTS_APP}"
  exports_stale "${EXPORTS_APP}/install.sql"
}

check_exportAPEX() {
  local app="${EXPORTS_APP}/application"
  file_has "${EXPORTS_APP}/install.sql" "application/create_application.sql" "application/pages/page_00001.sql" || return 1
  file_has "${app}/create_application.sql" "'dbFlux Fixture'" "FLOW: ${JOB_APP_ID}" || return 1
  file_has "${app}/pages/page_00001.sql" "P1_ITEM_COUNT" || return 1
  file_has "${app}/shared_components/files/js_demo_js.sql" "'js/demo.js'" || return 1
  file_has "${app}/shared_components/plugins/dynamic_action/demo_plugin.sql" "'DEMO_PLUGIN'" || return 1
  no_leftovers "$(dirname "${EXPORTS_APP}")"
}

#########################################
# Export APEX Plugin

prepare_exportAPEXPlugin() { exports_stale "${EXPORTS_PLUGIN}/demo_plugin.sql"; }

check_exportAPEXPlugin() {
  file_has "${EXPORTS_PLUGIN}/demo_plugin.sql" "'DEMO_PLUGIN'" "'js/demo_plugin.js'" "'css/demo_plugin.css'" || return 1
  if grep -n "P1_ITEM_COUNT" "${PROJECT_DIR}/${EXPORTS_PLUGIN}/demo_plugin.sql"; then
    echo "demo_plugin.sql holds the whole application, not only the plugin"
    return 1
  fi
  no_leftovers "${EXPORTS_PLUGIN}"
}

#########################################
# Export Plugin Files, Export Plugin File (current)

prepare_plugin_files() {
  rm -rf "${PROJECT_DIR:?}/${EXPORTS_PLUGIN}/src"
  exports_stale "${EXPORTS_PLUGIN}/src/js/demo_plugin.js"
}

check_exportPluginFiles() {
  local src="${EXPORTS_PLUGIN}/src"
  folder_is "${src}" js/demo_plugin.js css/demo_plugin.css || return 1
  file_is "${src}/js/demo_plugin.js" "// js/demo_plugin.js in the DB" || return 1
  file_is "${src}/css/demo_plugin.css" "/* css/demo_plugin.css in the DB */" || return 1
  no_leftovers "${EXPORTS_PLUGIN}"
}

check_exportCurrentPluginFile() {
  local src="${EXPORTS_PLUGIN}/src"
  folder_is "${src}" js/demo_plugin.js || return 1
  file_is "${src}/js/demo_plugin.js" "// js/demo_plugin.js in the DB" || return 1
  no_leftovers "${EXPORTS_PLUGIN}"
}

#########################################
# Export Static Application Files, Export Static Application File (current)

prepare_static_files() {
  reset_static_files || return 1
  rm -rf "${PROJECT_DIR:?}/${EXPORTS_STATIC}/src"
  exports_stale "${EXPORTS_STATIC}/src/js/demo.js"
}

# the generated .min.js and .js.map stay in the DB only
check_exportStaticFiles() {
  local src="${EXPORTS_STATIC}/src"
  folder_is "${src}" js/demo.js css/demo.css || return 1
  file_is "${src}/js/demo.js" "// js/demo.js in the DB" || return 1
  file_is "${src}/css/demo.css" "/* css/demo.css in the DB */" || return 1
  no_leftovers "${EXPORTS_STATIC}"
}

check_exportCurrentStaticFile() {
  local src="${EXPORTS_STATIC}/src"
  folder_is "${src}" js/demo.js || return 1
  file_is "${src}/js/demo.js" "// js/demo.js in the DB" || return 1
  no_leftovers "${EXPORTS_STATIC}"
}

#########################################
# Remove Static Application File (current): the file and its .min.js and .js.map, nothing else.
# exports_end brings the files back.

check_removeCurrentStaticFile() {
  local files
  files="$(static_files_in_db)"
  echo "--- static files in the DB: ${files:-none}"
  [[ "${files}" == "css/demo.css" ]] || return 1
  # the command leaves the file in the project, the user removes it
  [[ -f "${PROJECT_DIR}/${EXPORTS_STATIC}/src/js/demo.js" ]]
}

#########################################
# Export DB Schema into Folder, Export DB Object (current)

# demo_pkg in the DB differs from the project's files, its files are stale
prepare_schema_objects() {
  rm -rf "${PROJECT_DIR:?}/${EXPORTS_DB}_new"
  exports_stale "${EXPORTS_DB}/sources/packages/demo_pkg.pks" "${EXPORTS_DB}/sources/packages/demo_pkg.pkb" || return 1
  sql_as_app <<'SQL'
whenever sqlerror exit failure
create or replace package demo_pkg is
  -- the Spec in the DB
  procedure run;
end demo_pkg;
/
create or replace package body demo_pkg is
  -- the Body in the DB
  procedure run is
  begin
    null;
  end run;
end demo_pkg;
/
exit
SQL
}

check_exportSchema() {
  local new="${EXPORTS_DB}_new" file text rc=0
  while IFS='|' read -r file text; do
    file_has "${new}/${file}" "${text}" || rc=1
  done <<'FILES'
tables/demo_export_item.sql|create table demo_export_item
tables/demo_export_item.sql|exported by level C
constraints/primaries/demo_export_item_pk.sql|primary key (id)
constraints/uniques/demo_export_item_uk.sql|unique (code)
constraints/foreigns/demo_export_item_fk.sql|foreign key (parent)
constraints/checks/demo_export_item_ck.sql|check (code = upper(code))
indexes/primaries/demo_export_item_pk.sql|index demo_export_item_pk
indexes/uniques/demo_export_item_uk.sql|index demo_export_item_uk
indexes/defaults/demo_export_item_idx.sql|create index demo_export_item_idx on demo_export_item
sequences/demo_export_seq.sql|create sequence
views/demo_export_v.sql|select id
synonyms/private/demo_export_syn.sql|synonym demo_export_syn for
sources/types/demo_export_t.tps|as object (id number)
sources/functions/demo_export_f.sql|function demo_export_f return number
sources/procedures/demo_export_p.sql|procedure demo_export_p
sources/triggers/demo_export_trg.sql|demo_export_seq.nextval
sources/packages/demo_pkg.pks|-- the Spec in the DB
sources/packages/demo_pkg.pkb|-- the Body in the DB
tests/packages/test_demo_pkg.pks|--%suite(dbFlux level C fixture)
ddl/base/010_grants.sql|on DEMO_EXPORT_V to PUBLIC;
FILES
  [[ ${rc} -eq 0 ]] || return 1
  # the export goes into the new folder only
  file_is "${EXPORTS_DB}/sources/packages/demo_pkg.pks" "${EXPORTS_STALE}" || return 1
  no_leftovers db
}

# the spec and the body of the package are written, and both compile
check_exportObject() {
  local folder="${EXPORTS_DB}/sources/packages" others
  file_has "${folder}/demo_pkg.pks" "create or replace package demo_pkg" "-- the Spec in the DB" || return 1
  file_has "${folder}/demo_pkg.pkb" "create or replace package body demo_pkg" "-- the Body in the DB" || return 1
  run_as_app "${PROJECT_DIR}/${folder}/demo_pkg.pks" || return 1
  run_as_app "${PROJECT_DIR}/${folder}/demo_pkg.pkb" || return 1
  object_valid_since "${JOB_APP}" demo_pkg package || return 1
  object_valid_since "${JOB_APP}" demo_pkg "package body" || return 1
  others="$(find "${PROJECT_DIR}/${EXPORTS_DB}" -name '*demo_export_*')"
  [[ -z "${others}" ]] || { echo "exported more than the current object: ${others}"; return 1; }
  no_leftovers db
}

#########################################
# Export REST Module

prepare_exportREST() { exports_stale "${EXPORTS_REST}/demo.module.sql"; }

# the module file installs the module again
check_exportREST() {
  file_has "${EXPORTS_REST}/demo.module.sql" "/demo/" "ping" "pong" || return 1
  sql_as_app <<'SQL' || return 1
whenever sqlerror exit failure
begin
  ords.delete_module(p_module_name => 'demo');
  commit;
end;
/
exit
SQL
  run_as_app "${PROJECT_DIR}/${EXPORTS_REST}/demo.module.sql" || return 1
  [[ "$(query_as_app "select count(*) from user_ords_modules m join user_ords_templates t on t.module_id = m.id
      join user_ords_handlers h on h.template_id = t.id where m.name = 'demo' and t.uri_template = 'ping'")" == "1" ]] || {
    echo "the exported demo.module.sql does not install GET demo/ping:"
    cat "${PROJECT_DIR}/${EXPORTS_REST}/demo.module.sql"
    return 1
  }
  no_leftovers "$(dirname "${EXPORTS_REST}")"
}

#########################################

# exports_cell <cell> <title> <prepare> : one cell, with the snapshot of the job's connection and mode
exports_cell() {
  local name=$1 title=$2 connection=REST suffix=REST
  if [[ ${JOB_CONN} == "SQLNET" ]]; then
    connection="SQLNET ${JOB_MODE}"
    suffix="SQLNET.${JOB_MODE}"
  fi
  CELL_PREPARE=$3
  run_cell "${name}.${suffix}" "${title} / ${connection}" "${name}.${suffix}" "check_${name}"
  CELL_PREPARE=""
}

cells_exports() {
  exports_paths
  if [[ ${BOOTSTRAP_OK} == "YES" ]]; then
    assert_step exports.begin "save the project, create the objects to export" ok \
      "${STEPS_DIR}/exports-begin.log" exports_begin || { CELLS_RC=1; return 1; }
  fi
  exports_cell exportAPEX "Export APEX Application" prepare_exportAPEX
  exports_cell exportAPEXPlugin "Export APEX Plugin" prepare_exportAPEXPlugin
  exports_cell exportPluginFiles "Export Plugin Files" prepare_plugin_files
  exports_cell exportCurrentPluginFile "Export Plugin File (current)" prepare_plugin_files
  exports_cell exportStaticFiles "Export Static Application Files" prepare_static_files
  exports_cell exportCurrentStaticFile "Export Static Application File (current)" prepare_static_files
  exports_cell removeCurrentStaticFile "Remove Static Application File (current)" prepare_static_files
  exports_cell exportSchema "Export DB Schema into Folder" prepare_schema_objects
  exports_cell exportObject "Export DB Object (current)" prepare_schema_objects
  exports_cell exportREST "Export REST Module" prepare_exportREST
  if [[ ${BOOTSTRAP_OK} == "YES" ]]; then
    assert_step exports.end "the project and the DB are as before the export cells" ok \
      "${STEPS_DIR}/exports-end.log" exports_end || CELLS_RC=1
  fi
}
