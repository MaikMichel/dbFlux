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

printf "${CLR_LBLUE}Connection:${NC}    ${WHITE}${REST_SQL_URL}${NC}\n"
printf "${CLR_LBLUE}AppID:${NC}         ${WHITE}${DBFLOW_EXP_APP_ID}${NC}\n"
printf "${CLR_LBLUE}PluginID:${NC}      ${WHITE}${DBFLOW_EXP_PLG_ID}${NC}\n"
printf "${CLR_LBLUE}File:${NC}          ${WHITE}${DBFLOW_EXP_FNAME}${NC}\n"
printf "${CLR_LBLUE}Target:${NC}        ${WHITE}${DBFLOW_EXP_PATH}${NC}\n"
echo
printf "${CLR_LBLUE}$(date '+%d.%m.%Y %H:%M:%S') >> exporting Files from ${DBFLOW_EXP_APP_ID}/${DBFLOW_EXP_PLG_ID} to plugin/${DBFLOW_EXP_APP_ID}/${DBFLOW_EXP_PLG_ID}/src ${NC}\n"

headers=( "app-id:${DBFLOW_EXP_APP_ID}" "plugin-name:${DBFLOW_EXP_PLG_ID}" )
if [[ -n "${DBFLOW_EXP_FNAME}" ]]; then
  headers+=( "file-name:${DBFLOW_EXP_FNAME}" )
fi

rest_export_to_folder "exppluginfiles" "${DBFLOW_EXP_PATH}" "plugin files" "${headers[@]}" || exit 1
