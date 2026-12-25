#!/usr/bin/env bash
# Helpers of the cells (test/c/cells/*.sh) for database objects, project files and reports. Sourced by
# test/c/lib/job.sh, whose settings (JOB_*) and SQL helpers they use.
#
#   app_file <path>                  the path below the app schema's folder: db/<folder>/<path>
#   remove_project_files <path>...   removes files of the project, given relative to it
#   job_schemas                      the schemas of the job, one per line, each once
#   schema_user <schema>             the user a connection to that schema logs on with
#   sql_as <schema>                  the script on stdin as that schema, connected like dbFlow does
#   install_app_file <path>...       runs files of the app schema's folder as the app schema
#   object_state <schema> <name> <type>   <status>/NEW, or <status>/OLD when it was not compiled since
#                                    CELL_STARTED; nothing when it is missing
#   object_is <state> <schema> <name> <type>       check: the object has that state (VALID/NEW)
#   require_object <schema> <name> <type> <status>  setup: the object has that status, whenever compiled
#   drop_object <schema> <type> <name>    drops the object when it is there
#   fixture_app_installed            check: the app in the DB is the overlay's, with its static and plugin files
#   remove_app <app id>              removes the application when it is there
#   install_rest_module <file>       runs a module file of the project as the app schema
#   drop_rest_module                 removes the REST module demo
#   rest_module_installed            check: the REST module demo answers GET ping
#   cell_step <id> <title> <function> [<arg>...]
#                                    a step of a cell file that replays no snapshot: what its cells share
#                                    before them, a check without a replay, or its cleanup
#   without_colors <file>            the file without its color codes, on stdout
#   log_has <file> <regex>           a line of the file, without colors, matches; prints the file if not
#                                    (not the line: a PLS- in it would fail the step by dbFlow's rule)
#   syntax_error_line <file>         the regex of the problem line of the overlay's syntax error (line 5)

# folders of the data, logic and app parts are 0-2 of the layout, their schemas 3-5
app_file() {
  echo "db/${JOB_LAYOUT[2]}/$1"
}

# from inside the project, by relative path only, so an unset variable can't point it elsewhere
remove_project_files() (
  cd "${PROJECT_DIR:?}" || exit 1
  for file in "$@"; do
    [[ ! -f "./${file}" ]] || unlink "./${file}" || exit 1
  done
)

job_schemas() {
  printf '%s\n' "${JOB_DATA}" "${JOB_LOGIC}" "${JOB_APP}" | awk '!seen[$0]++'
}

# DB_APP_USER itself when it is the schema (SINGLE), else DB_APP_USER as proxy (dbFlow's ADR 0007)
schema_user() {
  if [[ "$(upper "$1")" == "$(upper "${JOB_APP_USER}")" ]]; then
    echo "${JOB_APP_USER}"
  else
    echo "${JOB_APP_USER}[$1]"
  fi
}

sql_as() {
  sqlplus -s -L "$(schema_user "$1")/${APP_PWD}@${DB_TNS}"
}

# a file with a compile error is stored too (INVALID): a setup checks the state it needs with require_object
install_app_file() {
  local file
  for file in "$@"; do
    file="$(app_file "${file}")"
    [[ -f "${PROJECT_DIR}/${file}" ]] || { echo "no file ${file}"; return 1; }
    echo "--- ${file}"
    sql_as "${JOB_APP}" <<SQL || return 1
whenever sqlerror exit failure
set define off
@${PROJECT_DIR}/${file}
exit
SQL
  done
}

object_state() {
  query_as_system "select status || '/' || case when last_ddl_time >= to_date('${CELL_STARTED:-}', 'YYYYMMDDHH24MISS') then 'NEW' else 'OLD' end
    from dba_objects where owner = upper('$1') and object_name = upper('$2') and object_type = upper('$3')"
}

object_is() {
  local state
  state="$(object_state "$2" "$3" "$4")"
  echo "--- $2.$3 ($4): ${state:-missing}, expected $1"
  [[ "${state}" == "$1" ]]
}

require_object() {
  local state
  state="$(object_state "$1" "$2" "$3")"
  echo "--- $1.$2 ($3): ${state:-missing}, expected $4"
  [[ "${state%/*}" == "$4" ]]
}

drop_object() {
  sql_as_system <<SQL
whenever sqlerror exit failure
begin
  for o in (select 1 from dba_objects where owner = upper('$1') and object_type = upper('$2') and object_name = upper('$3')) loop
    execute immediate 'drop $2 $1.$3';
  end loop;
end;
/
exit
SQL
}

fixture_app_installed() {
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

remove_app() {
  sql_as "${JOB_APP}" <<SQL
whenever sqlerror exit failure
begin
  apex_util.set_workspace(upper('${JOB_WORKSPACE}'));
  for a in (select application_id from apex_applications where application_id = $1) loop
    apex_application_install.remove_application(a.application_id);
  end loop;
  commit;
end;
/
exit
SQL
}

install_rest_module() {
  sql_as "${JOB_APP}" <<SQL
whenever sqlerror exit failure
set define off
@${PROJECT_DIR}/$1
exit
SQL
}

drop_rest_module() {
  sql_as "${JOB_APP}" <<'SQL'
whenever sqlerror exit failure
begin
  for m in (select name from user_ords_modules where name = 'demo') loop
    ords.delete_module(p_module_name => m.name);
  end loop;
  commit;
end;
/
exit
SQL
}

rest_module_installed() {
  [[ "$(query_as_app "select count(*) from user_ords_modules m join user_ords_templates t on t.module_id = m.id
      join user_ords_handlers h on h.template_id = t.id where m.name = 'demo' and t.uri_template = 'ping'")" == "1" ]] || {
    echo "the REST module demo with GET ping is not installed"
    return 1
  }
}

cell_step() {
  local id=$1 title=$2
  shift 2
  if [[ ${BOOTSTRAP_OK} != "YES" ]]; then
    skip_after_failed_bootstrap "${id}" "${title}"
    return 1
  fi
  # shellcheck disable=SC2034 # CELLS_RC is job.sh's
  assert_step "${id}" "${title}" ok "${STEPS_DIR}/cell-${id}.log" "$@" || { CELLS_RC=1; return 1; }
}

without_colors() {
  sed 's/\x1b\[[0-9;]*m//g' "$1"
}

syntax_error_line() {
  echo "^ERROR PLS-00103 $1:5:[0-9]+ .*\"END\""
}

log_has() {
  [[ -f "$1" ]] || { echo "no file $1"; return 1; }
  without_colors "$1" | grep -E -- "$2" > /dev/null && { echo "--- $(basename "$1") has: $2" | sed 's/PLS-/PLS /g'; return 0; }
  echo "no line of $1 matches: $2"
  echo "--- its first lines:"
  head -c 3000 "$1"
  return 1
}
