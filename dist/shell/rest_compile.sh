#!/usr/bin/env bash

# this is our source directory
SCRIPT_DIR="$( cd -- "$( dirname -- "${BASH_SOURCE[0]:-$0}"; )" &> /dev/null && pwd 2> /dev/null; )";

# let's include some global vars like color or some methods
source "${SCRIPT_DIR}/_lib.sh"

# shared REST helpers (token handling, response rendering, curl wrappers)
source "${SCRIPT_DIR}/_rest_lib.sh"

# initialze session vars like NLS or JAVA_TOOL_OPTIONS
initialize_session;

######################################################

basepath=$(pwd)
MDATE=`date +%Y-%m-%dT%H:%M:%S%z`


# expand_includes <SQL file> <target file> [<true>]: appends the content of the files the SQL file
# includes with @@ (relative to its folder) to the target file. The other lines of the SQL file are
# appended too, except with true: install.sql of an application only includes.
function expand_includes() {
  local sql_file=$1
  local target_file=$2
  local includes_only=$3
  local line
  local include_path

  # most files of an application include nothing, and some are large
  if [[ "${includes_only}" != "true" ]] && ! grep -q '@@' "${sql_file}"; then
    awk 1 "${sql_file}" >> "${target_file}"
    return
  fi

  while IFS= read -r line || [[ -n "${line}" ]]; do
    if [[ "${line}" =~ ^[[:space:]]*@@([^[:space:]\;]+) ]]; then
      include_path="$(dirname "${sql_file}")/${BASH_REMATCH[1]}"
      if [[ ! -f "${include_path}" ]]; then
        print_rest_status_message "error" "Error" "included SQL file ${include_path} does not exist"
        return 1
      fi
      expand_includes "${include_path}" "${target_file}" || return 1
    elif [[ "${includes_only}" != "true" ]]; then
      printf '%s\n' "${line}" >> "${target_file}"
    fi
  done < "${sql_file}"
}

# imports the application of an install.sql with the target ID, into the workspace and the schema of
# rest_compile: its Client contract takes no other target
function import_app_rest() {
  local install_file=$1
  local target_app_id=$2
  local payload_file

  payload_file="$(mktemp "${TMPDIR:-/tmp}/dbflux-rest-import.XXXXXX")" || return 1
  if ! expand_includes "${install_file}" "${payload_file}" true; then
    rm -f "${payload_file}"
    return 1
  fi
  if [[ ! -s "${payload_file}" ]]; then
    rm -f "${payload_file}"
    print_rest_status_message "error" "Error" "${install_file} includes no file, so it is no exported application"
    return 1
  fi

  print_rest_status_message "info" "Running" "Import of ${install_file} as application ${target_app_id}"
  rest_post_json "impapp" "${payload_file}" "target-app-id:${target_app_id}"
  local rest_rc=$?
  rm -f "${payload_file}"
  return ${rest_rc}
}

function run_sql_file_rest() {
  local sql_file=$1

  if [[ ! -f "${sql_file}" ]]; then
    print_rest_status_message "error" "Error" "SQL file ${sql_file} does not exist"
    return 1
  fi

  if ! command -v zip >/dev/null 2>&1; then
    timelog "REST execution failed: zip command is required for REST compile payloads" "${failure}"
    return 1
  fi

  abs_file="$(realpath "$sql_file")"
  rel_file="${abs_file#"$basepath"/}"

  local payload_dir
  local payload_file
  payload_dir="$(mktemp -d "${TMPDIR:-/tmp}/dbflux-rest-compile.XXXXXX")"
  payload_file="${payload_dir}/payload.zip"

  mkdir -p "${payload_dir}/$(dirname "${rel_file}")"
  dbflow_expand_sql_file "${sql_file}" "${payload_dir}/${rel_file}"
  if [[ $? -ne 0 ]]; then
    rm -rf "${payload_dir}"
    print_rest_status_message "error" "Error" "REST compile payload preparation failed for ${sql_file}"
    return 1
  fi

  (
    cd "${payload_dir}" && zip -q "${payload_file}" "${rel_file}"
  )
  local zip_rc=$?

  if [[ ${zip_rc} -ne 0 ]]; then
    rm -rf "${payload_dir}"
    timelog "REST execution failed: could not create ZIP payload for ${rel_file}" "${failure}"
    return ${zip_rc}
  fi

  print_rest_status_message "info" "Running" "File ${sql_file}"
  rest_post_json "compile" "${payload_file}" "file-name:${sql_file}"
  local rest_rc=$?

  rm -rf "${payload_dir}"

  [[ ! "${REST_LAST_RESPONSE}" =~ ^[[:space:]]*\{ ]] || print_rest_log_results_table "${REST_LAST_RESPONSE}"

  return ${rest_rc}
}


print_rest_status_message "info" "Sourcefile" "${DBFLOW_WSPACE}"
print_rest_status_message "info" "OS-Time" "${MDATE}"

if [[ ${DBFLOW_TARGET_APP_ID:-0} -gt 0 ]]; then
  import_app_rest "${DBFLOW_WSPACE}" "${DBFLOW_TARGET_APP_ID}"
elif [[ ${DBFLOW_MOVEYN} == "YES" ]]; then
  # a static or plugin file: the SQL file next to it uploads it
  run_sql_file_rest "${DBFLOW_WSPACE}.sql" && move_upload_to_dist
else
  run_sql_file_rest "${DBFLOW_WSPACE}"
fi
REST_RC=$?
if [[ ${REST_RC} -eq 0 ]]; then
  if [[ ${REST_ERRORS_FOUND} -eq 0 ]]; then
    echo
    print_rest_success_message
  fi
  if [[ -n ${DBFLOW_ADDITIONAL_OUTPUT} ]]; then
    printf "${CLR_LBLUE}${DBFLOW_ADDITIONAL_OUTPUT}${NC}\n"
  fi
fi
exit ${REST_RC}
