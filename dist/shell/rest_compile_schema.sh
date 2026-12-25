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

MDATE=`date +%Y-%m-%dT%H:%M:%S%z`

compile_all="FALSE"
if [[ "${DBFLOW_SQL_COMPILE_OPTION}" == "true" ]]; then
  compile_all="TRUE"
fi

print_rest_status_message "info" "Schema" "${REST_APP_SCHEMA}"
print_rest_status_message "info" "Compile All" "${compile_all}"
print_rest_status_message "info" "OS-Time" "${MDATE}"

# the server refuses enable-warnings unless it is a bare dbms_warning value, the provider builds it
rest_post_json "compileschema" "" \
  "compile-all:${compile_all}" \
  "db-folder:${DBFLOW_DB_FOLDER:-db}" \
  "enable-warnings:${DBFLOW_ENABLE_WARNINGS}" \
  "warning-string:${DBFLOW_SQL_WARNING_STRING:-NIX}" \
  "warning-excludes:${DBFLOW_SQL_WARNING_EXCLUDE:--1}"
REST_RC=$?

if [[ ${REST_ERRORS_FOUND} -ne 0 ]]; then
  echo "------------------------------------------------------------------------------------"
  printf "${CLR_DGRAY}due to a bug (${NC}#170898${CLR_DGRAY}) in VSCode there are no multiline error messages at the moment${NC}\n"
elif [[ ${REST_RC} -eq 0 ]]; then
  print_rest_success_message
fi

exit ${REST_RC}
