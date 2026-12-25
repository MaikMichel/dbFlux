#!/usr/bin/env bash
# Helpers of the cells (test/c/cells/*.sh) for database objects, project files and reports. Sourced by
# test/c/lib/job.sh, whose settings (JOB_*) and SQL helpers they use.
#
#   app_file <path>                  the path below the app schema's folder: db/<folder>/<path>
#   remove_project_files <path>...   removes files of the project, given relative to it
#   job_schemas                      the schemas of the job, one per line, each once
#   sql_as <schema>                  the script on stdin as that schema, connected like dbFlow does
#   install_app_file <path>...       runs files of the app schema's folder as the app schema
#   require_object <schema> <name> <type> <status>
#   drop_object <schema> <type> <name>    drops the object when it is there
#   cell_step <id> <title> <function> [<arg>...]
#                                    a step of a cell file outside run_cell, e.g. its cleanup
#   log_has <file> <regex>           a line of the file, without colors, matches; prints the file if not
#                                    (not the line: a PLS- in it would fail the step by dbFlow's rule)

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

sql_as() {
  local user="${JOB_APP_USER}"
  [[ "$(upper "$1")" == "$(upper "${JOB_APP_USER}")" ]] || user="${JOB_APP_USER}[$1]"
  sqlplus -s -L "${user}/${APP_PWD}@${DB_TNS}"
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

require_object() {
  local status
  status="$(query_as_system "select status from dba_objects
    where owner = upper('$1') and object_name = upper('$2') and object_type = upper('$3')")"
  echo "--- $1.$2 ($3): ${status:-missing}, expected $4"
  [[ "${status}" == "$4" ]]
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

cell_step() {
  local id=$1 title=$2
  shift 2
  if [[ ${BOOTSTRAP_OK} != "YES" ]]; then
    ASSERT_RESULTS+=( "SKIP:${id}:${title}" )
    echo "SKIP - cell ${id}: ${title}: the bootstrap failed"
    return 1
  fi
  # shellcheck disable=SC2034 # CELLS_RC is job.sh's
  assert_step "${id}" "${title}" ok "${STEPS_DIR}/cell-${id}.log" "$@" || { CELLS_RC=1; return 1; }
}

log_has() {
  [[ -f "$1" ]] || { echo "no file $1"; return 1; }
  sed 's/\x1b\[[0-9;]*m//g' "$1" | grep -E -- "$2" > /dev/null && { echo "--- $(basename "$1") has: $2" | sed 's/PLS-/PLS /g'; return 0; }
  echo "no line of $1 matches: $2"
  echo "--- its first lines:"
  head -c 3000 "$1"
  return 1
}
