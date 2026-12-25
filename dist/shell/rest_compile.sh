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

basefl=$(basename -- "${DBFLOW_FILE}")
basepath=$(pwd)
extension="${basefl##*.}"
MDATE=`date +%Y-%m-%dT%H:%M:%S%z`


function run_sql_file_rest() {
  local targetschema=$1
  local sql_file=$2
  local use_embeded=$3

  if [[ ! -f "${sql_file}" ]]; then
    print_rest_status_message "error" "Error" "SQL file ${sql_file} does not exist"
    return 1
  fi

  if [[ ${use_embeded} == "true" ]]; then
    print_rest_status_message "info" "Parsing" "Calling included SQL files from ${sql_file}"
    local line
    local include_file
    local include_path
    local include_has_embedded
    local include_base
    local counter=0
    include_base=$(dirname "${sql_file}")

    while IFS= read -r line; do
      if [[ "${line}" =~ ^[[:space:]]*@@([^[:space:];]+) ]]; then
        include_file="${BASH_REMATCH[1]}"
        include_path="${include_base}/${include_file}"

        if [[ -f "${include_path}" ]]; then
          counter=$((counter+1))
          if grep -Eq '^[[:space:]]*@@([^[:space:];]+)' "${include_path}"; then
            include_has_embedded=true
          else
            include_has_embedded=false
          fi

          run_sql_file_rest "${targetschema}" "${include_path}" "${include_has_embedded}"
          if [[ $? -ne 0 ]]; then
            return 1
          fi
        else
          print_rest_status_message "error" "Error" "included SQL file ${include_path} does not exist"
          return 1
        fi
      fi
    done < "${sql_file}"

    return 0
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

run_sql_file_rest "${REST_APP_SCHEMA}" "${DBFLOW_WSPACE}" false
REST_RC=$?
if [[ ${REST_RC} -eq 0 ]]; then
  if [[ ${REST_ERRORS_FOUND} -eq 0 ]]; then
    echo
    print_rest_success_message
  fi
fi
exit ${REST_RC}
