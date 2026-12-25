#!/usr/bin/env bash

# this is our source directory
SCRIPT_DIR="$( cd -- "$( dirname -- "${BASH_SOURCE[0]:-$0}"; )" &> /dev/null && pwd 2> /dev/null; )";

# let's include some global vars like color or some methods
source "${SCRIPT_DIR}/_lib.sh"

# initialze session vars like NLS or JAVA_TOOL_OPTIONS
initialize_session;

######################################################

printf "${CYAN}Generating project with following options${NC}\n"
printf "  Project:                          ${BWHITE}${wiz_project_name}${NC}\n"
printf "  Mode:                             ${BWHITE}${wiz_project_mode}${NC}\n"
printf "  Connection Mode:                  ${BWHITE}${wiz_conn_mode}${NC}\n"
printf "  Build Branch:                     ${BWHITE}${wiz_build_branch}${NC}\n"
printf "  Create Changelos:                 ${BWHITE}${wiz_create_changelogs}${NC}\n"
printf "  Schema Changelog proccessed:      ${BWHITE}${wiz_chl_schema}${NC}\n"
if [[ "${wiz_conn_mode}" == "REST" ]]; then
  printf "  REST SQL URL:                     ${BWHITE}${wiz_rest_sql_url}${NC}\n"
  printf "  REST App Schema:                  ${BWHITE}${wiz_rest_app_schema}${NC}\n"
  printf "  REST Workspace:                   ${BWHITE}${wiz_rest_workspace}${NC}\n"
  printf "  REST Uses OAuth:                  ${BWHITE}${wiz_rest_uses_oauth}${NC}\n"
  if [[ "${wiz_rest_uses_oauth}" != "FALSE" ]]; then
    printf "  REST OAuth URL:                   ${BWHITE}${wiz_rest_oauth_token_url}${NC}\n"
  fi
  # the token is a secret: only say where it comes from (setup.sh keeps the one of apply.env)
  if [[ -n "${wiz_rest_client_token}" ]]; then
    printf "  REST Client Token:                ${BWHITE}new value${NC}\n"
  else
    printf "  REST Client Token:                ${BWHITE}from apply.env${NC}\n"
  fi
else
  printf "  Connection:                       ${BWHITE}${wiz_db_tns}${NC}\n"
  printf "  Admin User:                       ${BWHITE}${wiz_db_admin_user}${NC}\n"
  printf "  Deployment User:                  ${BWHITE}${wiz_db_app_user}${NC}\n"
fi
printf "  Location depot:                   ${BWHITE}${wiz_depot_path}${NC}\n"
printf "  Location logs:                    ${BWHITE}${wiz_logpath}${NC}\n"
printf "  Branch is mapped to Stage:        ${BWHITE}${wiz_stage}${NC}\n"
printf "  SQl commandline:                  ${BWHITE}${wiz_sqlcli}${NC}\n"
printf "  Clear schema on init:             ${BWHITE}${wiz_clear_schema_on_init}${NC}\n"
printf "  Install default tools:            ${BWHITE}${wiz_with_tools}${NC}\n"
printf "  Configure with default apps:      ${BWHITE}${wiz_apex_ids}${NC}\n"
printf "  Configure with default modules:   ${BWHITE}${wiz_rest_modules}${NC}\n"
printf "  Just install environment onyl:    ${BWHITE}${env_only}${NC}\n"



# check if working dir is a git dir otherwise init
if [[ ! -d ".git" ]]; then
  printf "${CLR_LBLUE}Initializing git${NC}\n"
  git init
fi

if [[ ! -d ".dbFlow" ]]; then
  printf "${CLR_LBLUE}clone dbFlow as submodule${NC}\n"
  git submodule add --force https://github.com/MaikMichel/dbFlow.git .dbFlow
else
  printf "${CLR_LBLUE}pulling changes from dbFLow submodule${NC}\n"
  cd .dbFlow
  git pull
  cd ..
fi


printf "${CLR_GREEN}dbFlow initialized${NC}\n"
printf "${CLR_DGRAY}Documentation can be found here: ${CLR_LBLUE}https://maikmichel.github.io/dbFlow/${NC}\n"

setup_args=(-g "${wiz_project_name}" -w)
if [[ "${env_only}" == "YES" ]]; then
  setup_args+=(-e)
fi

.dbFlow/setup.sh "${setup_args[@]}"
