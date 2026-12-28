#!/bin/bash

# Reset
NC="\e[0m"       # Text Reset

# Regular Colors
ESC="\e"

BSE_RESET="[0m";
BSE_DGRAY="[90m"          # Dark Gray
BSE_LBLUE="[38;5;74m"     # Light Blue
BSE_REDBGR="[41m"         # Red Background


BSE_LVIOLETE="[38;5;68m"     # Light Violet
BSE_GREENBGR="[48;5;28m"     # Light Violet
BSE_GREEN="[38;5;28m"     # Light Violet
BSE_ORANGEBGR="[48;5;172m"     # Light Violet
BSE_ORANGE="[38;5;172m"     # Light Violet
BSE_RED="[31m"     # Light Violet


CLR_DGRAY="${ESC}${BSE_DGRAY}"          # Dark Gray
CLR_LBLUE="${ESC}${BSE_LBLUE}"     # Light Blue
CLR_REDBGR="${ESC}${BSE_REDBGR}"         # Red Background
CLR_RED="${ESC}${BSE_RED}"         # Red Background
CLR_ORANGE="${ESC}${BSE_ORANGE}"    # Orange
CLR_GREEN="${ESC}${BSE_GREEN}"        # Green
CLR_LVIOLETE="${ESC}${BSE_LVIOLETE}"        # Green


lsourced="TRUE"

function initialize_session() {
  # Language and territory of the user's own NLS_LANG win. The default has English messages and the
  # German number and date formats the scripts expect. The files are UTF-8, so the character set is fixed.
  local nls="${NLS_LANG:-}"
  nls="${nls%%.*}"
  export NLS_LANG="${nls:-AMERICAN_GERMANY}.AL32UTF8"
  export NLS_DATE_FORMAT="DD.MM.YYYY HH24:MI:SS"
  case "${LANG:-}" in
    *[Uu][Tt][Ff]-8 | *[Uu][Tt][Ff]8) ;;
    *) export LANG="en_US.UTF-8" ;;
  esac

  export CUSTOM_JDBC="-XX:+TieredCompilation -XX:TieredStopAtLevel=1"
  export JAVA_TOOL_OPTIONS="-Duser.language=en -Duser.region=US -Dfile.encoding=UTF-8"

  # colored output in sqlplus inside git-bash
  case $(uname | tr '[:upper:]' '[:lower:]') in
  mingw64_nt-10*)
    chcp.com 65001
  ;;
  esac
}

# Emit the SQL*Plus/SQLcl definitions corresponding to dbFlow's VAR_LIST.
# Values are passed by the extension as DBFLOW_VAR_<NAME> so only explicitly
# allowlisted variables are made available to compiled SQL files.
function dbflow_compile_var_value() {
  local var_name="$1"
  local upper_name
  local var_key

  upper_name="$(printf '%s' "${var_name}" | tr '[:lower:]' '[:upper:]')"
  case "${upper_name}" in
    MODE)
      printf 'patch'
      ;;
    VERSION)
      printf '0.0.0'
      ;;
    *)
      var_key="DBFLOW_VAR_${var_name}"
      printf '%s' "${!var_key-}"
      ;;
  esac
}

function dbflow_sql_var_defines() {
  local var_name
  local var_value
  local -a var_array

  printf 'define VERSION="0.0.0" "UNDEFINED"\n'
  printf 'define MODE="patch" "UNDEFINED"\n'

  IFS=':' read -r -a var_array <<< "${DBFLOW_VAR_LIST:-}"
  for var_name in "${var_array[@]}"; do
    [[ "${var_name}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    case "$(printf '%s' "${var_name}" | tr '[:lower:]' '[:upper:]')" in
      MODE|VERSION)
        continue
        ;;
    esac
    var_value="$(dbflow_compile_var_value "${var_name}")"
    printf 'define %s="%s" "UNDEFINED"\n' "$(printf '%s' "${var_name}" | tr '[:lower:]' '[:upper:]')" "${var_value}"
  done
}

# Expand dbFlow's ^NAME references in a temporary REST payload. The REST
# endpoint executes statements directly and therefore cannot perform the
# SQL*Plus substitution that the SQL CLI performs.
function dbflow_expand_sql_file() {
  local source_file="$1"
  local target_file="$2"
  local line
  local var_name
  local var_value
  local -a var_array

  var_array=(VERSION MODE)
  IFS=':' read -r -a var_array <<< "${DBFLOW_VAR_LIST:-}"
  var_array=(VERSION MODE "${var_array[@]}")
  # longest names first, so ^APP_NAME is not partly replaced by ^APP
  IFS=$'\n' read -r -d '' -a var_array < <(printf '%s\n' "${var_array[@]}" | awk '{ print length($0) "\t" $0 }' | sort -rn | cut -f2- && printf '\0')
  : > "${target_file}" || return 1

  while IFS= read -r line || [[ -n "${line}" ]]; do
    for var_name in "${var_array[@]}"; do
      [[ "${var_name}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
      var_value="$(dbflow_compile_var_value "${var_name}")"
      line="${line//^${var_name}/${var_value}}"
    done
    printf '%s\n' "${line}" >> "${target_file}" || return 1
  done < "${source_file}"
}

## Logging
failure="failure"
success="success"
warning="warning"
info="info"

RED="\033[0;31m"          # Red
GREEN="\033[0;32m"        # Green
YELLOW="\033[0;33m"       # Yellow
CYAN="\033[0;36m"         # Cyan
WHITE="\033[0;97m"        # White
NC="\033[0m"       # Text Reset

timelog () {
  local text=${1:-""}
  local type=${2:-""}

  case "$type" in
    "${failure}")
      color=${RED}
      reset=${NC}
      ;;
    "${success}")
      color=${GREEN}
      reset=${NC}
      ;;
    "${warning}")
      color=${YELLOW}
      reset=${NC}
      ;;
    "${info}")
      color=${CYAN}
      reset=${NC}
      ;;
    *)
      color=${WHITE}
      reset=${NC}
  esac

  LOGTIME=`date "+%Y-%m-%d %H:%M:%S"`
  echo -e "${WHITE}$LOGTIME${NC}: ${color}${text}${reset}";
}

function print_rest_status_message() {
  local level="$1"
  local label="$2"
  local message="$3"

  local label_color="${CLR_LVIOLETE}"
  local message_color="${WHITE}"

  if [[ "${level}" == "error" ]]; then
    label_color="${CLR_ORANGE}"
    message_color="${CLR_RED}"
  fi

  printf "%b%-11s%b %b%s%b\n" \
    "${label_color}" "${label}:" "${NC}" \
    "${message_color}" "${message}" "${NC}"
}

# move_upload_to_dist: the upload SQL file next to a static or plugin file (DBFLOW_WSPACE) is uploaded,
# so it moves from src/ to dist/. Relative to the project, whose own path may hold a folder src/ too
function move_upload_to_dist() {
  local upload_file="${DBFLOW_WSPACE}.sql"
  # split instead of ${upload_file/...}: the bash versions differ in how they read a quoted "\/"
  local target="${upload_file%%/src/*}/dist/${upload_file#*/src/}"

  mkdir -p "$(dirname "${target}")" && mv "${upload_file}" "${target}"
}

# the schema of a numbered schema folder: 02_demo_app -> demo_app (like stripNumericPrefix in SchemaFolder.ts)
function strip_numeric_prefix() {
  if [[ "$1" =~ ^[0-9]+_(.+)$ ]]; then
    printf '%s' "${BASH_REMATCH[1]}"
  else
    printf '%s' "$1"
  fi
}

# unzip, but its exit code 1 is only a warning (an archive without entries is one)
function unzip_tolerant() {
  unzip "$@"
  [[ $? -le 1 ]]
}

# unzip_export <zip> <folder> <what>: unzips an export into the folder. An export without files is
# no error. `what` names the exported files in the output.
function unzip_export() {
  local zip_file="$1"
  local folder="$2"
  local what="$3"

  # an archive without entries consists of its end record only
  if [[ "$(head -c 4 "${zip_file}")" == $'PK\x05\x06' ]]; then
    printf "${CLR_ORANGE}$(date '+%d.%m.%Y %H:%M:%S') >> Nothing found to export, no ${what} written${NC}\n"
    return 0
  fi

  printf "${CLR_LBLUE}$(date '+%d.%m.%Y %H:%M:%S') >> Unzipping exported ${what} ... ${NC}\n"
  if ! unzip_tolerant -o "${zip_file}" -d "${folder}"; then
    printf "${CLR_REDBGR}Error detected on unzipping the export${NC}\n"
    return 1
  fi
  printf "${CLR_GREEN}$(date '+%d.%m.%Y %H:%M:%S') >> export done${NC}\n"
}

# unpack_export <base> <folder> <what>: decodes the ZIP the SQL client printed as base64 into
# <base>.zip.base64 and unzips it into the folder (unzip_export). When the client printed an ORA- error
# or anything else that is no archive, its output is shown, the files in the folder stay and the
# function fails.
function unpack_export() {
  local base="$1"
  local folder="$2"
  local what="$3"

  if ! grep -q "ORA-.*:" "${base}.zip.base64"; then
    printf "${CLR_LBLUE}$(date '+%d.%m.%Y %H:%M:%S') >> Decoding exported ${what} ... ${NC}\n"
    if base64 -d -i "${base}.zip.base64" > "${base}.zip" && unzip_tolerant -tqq "${base}.zip" > /dev/null 2>&1; then
      rm "${base}.zip.base64"
      local export_rc=0
      unzip_export "${base}.zip" "${folder}" "${what}" || export_rc=$?
      rm "${base}.zip"
      return ${export_rc}
    fi
    rm -f "${base}.zip"
  fi

  printf "${CLR_REDBGR}Error detected on export${NC}\n"
  printf "%b" "${CLR_RED}"
  cat "${base}.zip.base64"
  printf "%b\n" "${NC}"
  rm "${base}.zip.base64"
  return 1
}
