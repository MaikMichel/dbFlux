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

tmpzip="$(mktemp "${TMPDIR:-/tmp}/dbflux-rest-exppluginfiles.XXXXXX")"

headers=( "app-id:${DBFLOW_EXP_APP_ID}" "plugin-name:${DBFLOW_EXP_PLG_ID}" )
if [[ -n "${DBFLOW_EXP_FNAME}" ]]; then
  headers+=( "file-name:${DBFLOW_EXP_FNAME}" )
fi

rest_post_download "exppluginfiles" "${tmpzip}" "${headers[@]}"
if [[ $? -ne 0 ]]; then
  rm -f "${tmpzip}"
  printf "${CLR_REDBGR}Error detected on export${NC}\n"
  exit 1
fi

printf "${CLR_LBLUE}$(date '+%d.%m.%Y %H:%M:%S') >> Unzipping exported plugin files ... ${NC}\n"
mkdir -p "${DBFLOW_EXP_PATH}"
if ! rest_unzip "${tmpzip}" "${DBFLOW_EXP_PATH}"; then
  rm -f "${tmpzip}"
  printf "${CLR_REDBGR}Error detected on unzipping the export${NC}\n"
  exit 1
fi
rm -f "${tmpzip}"
printf "${CLR_GREEN}$(date '+%d.%m.%Y %H:%M:%S') >> export done${NC}\n"
