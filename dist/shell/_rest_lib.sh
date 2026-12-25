#!/bin/bash
# Shared helpers for all REST mode (CONN_MODE=REST) scripts.
# Expects _lib.sh to be sourced already (colors, print_rest_status_message)
# and the DBFLOW_REST_* environment variables to be set by the task provider.

REST_SQL_URL="${DBFLOW_REST_SQL_URL}"
REST_OAUTH_TOKEN_URL="${DBFLOW_REST_OAUTH_TOKEN_URL}"
REST_APP_SCHEMA="${DBFLOW_REST_APP_SCHEMA}"
REST_USES_OAUTH="${DBFLOW_REST_USES_OAUTH:-TRUE}"
REST_CLIENT_TOKEN="${DBFLOW_REST_CLIENT_TOKEN}"
REST_ALLOW_HTTP="${DBFLOW_REST_ALLOW_HTTP:-FALSE}"
REST_PROXY="${DBFLOW_REST_PROXY}"
REST_ERRORS_FOUND=0
REST_ACCESS_TOKEN=""
REST_ACCESS_TOKEN_EXPIRES_AT=0
REST_TOKEN_EXPIRY_SAFETY_SECONDS=30
REST_CONNECT_TIMEOUT="${DBFLOW_REST_CONNECT_TIMEOUT:-10}"
REST_TOKEN_MAX_TIME="${DBFLOW_REST_TOKEN_MAX_TIME:-30}"
REST_COMPILE_MAX_TIME="${DBFLOW_REST_COMPILE_MAX_TIME:-120}"
REST_EXPORT_MAX_TIME="${DBFLOW_REST_EXPORT_MAX_TIME:-600}"
REST_LAST_RESPONSE=""

function print_rest_success_message() {
  local color_off=""
  local color_greenb=""
  local color_green=""

  if [[ "${DBFLOW_COLOR_ON}" == "true" ]]; then
    color_off="${ESC}${BSE_RESET}"
    color_greenb="${ESC}${BSE_GREENBGR}"
    color_green="${ESC}${BSE_GREEN}"
  fi

  printf "%bSuccessful%b   %b%s%b\n" \
    "${color_greenb}" "${color_off}" \
    "${color_green}" "$(date +%Y-%m-%dT%H:%M:%S%z)" "${color_off}"
}

function print_rest_log_results_table() {
  local json_response="$1"

  # Optional output only: if jq is missing we skip table rendering silently.
  if ! command -v jq >/dev/null 2>&1; then
    return 0
  fi

  # Print only if log_results exists and has more than one entry.
  local has_log_results
  has_log_results=$(jq -r 'if ((.log_results? | type) == "array") and ((.log_results | length) > 1) then "true" else "false" end' <<< "${json_response}" 2>/dev/null)
  if [[ "${has_log_results}" != "true" ]]; then
    return 0
  fi

  print_rest_status_message "info" "Log" "log_results"
  printf "%-4s %-18s %-10s %-12s %s\n" "#" "statement_type" "status" "duration_ms" "error_message"
  printf "%-4s %-18s %-10s %-12s %s\n" "----" "------------------" "----------" "------------" "-------------"

  local parsed_rows
  parsed_rows=$(jq -r '
      .log_results
      | to_entries[]
      | [
          ((.key + 1) | tostring),
          ((.value.statement_type // "-") | tostring),
          ((.value.status // "-") | tostring),
          ((.value.duration_ms // "-") | tostring),
          ((.value.error_message // "-") | tostring | gsub("[\\r\\n\\t]+"; " "))
        ]
      | @tsv
    ' <<< "${json_response}" 2>/dev/null)

  if [[ -z "${parsed_rows}" ]]; then
    return 0
  fi

  while IFS=$'\t' read -r idx statement_type status duration_ms error_message; do
    [[ -n "${idx}" ]] || continue
    printf "%-4s %-18s %-10s %-12s %s\n" "${idx}" "${statement_type}" "${status}" "${duration_ms}" "${error_message}"
  done <<< "${parsed_rows}"
}


# prints one line the dbflux-plsql problem matchers understand
function print_problem_line() {
  local severity="$1"
  local code="$2"
  local fileinfo="$3"
  local message="$4"

  local color_off=""
  local color_dgray=""
  local sev_bg=""
  local sev_fg=""

  if [[ "${DBFLOW_COLOR_ON}" == "true" ]]; then
    color_off="${ESC}${BSE_RESET}"
    color_dgray="${ESC}${BSE_DGRAY}"
    if [[ "${severity}" == "WARNING" ]]; then
      sev_bg="${ESC}${BSE_ORANGEBGR}"
      sev_fg="${ESC}${BSE_ORANGE}"
    else
      sev_bg="${ESC}${BSE_REDBGR}"
      sev_fg="${ESC}${BSE_RED}"
    fi
  fi

  printf "%b%s%b %b%s%b %b%s%b %b%s%b\n" \
    "${sev_bg}" "${severity}" "${color_off}" \
    "${sev_fg}" "${code}" "${color_off}" \
    "${color_dgray}" "${fileinfo}" "${color_off}" \
    "${sev_fg}" "${message}" "${color_off}"
}

# succeeds only when the answer is JSON with success:true
function rest_response_succeeded() {
  local json_response="$1"

  if command -v jq >/dev/null 2>&1; then
    jq -e '(.success // false) == true' >/dev/null 2>&1 <<< "${json_response}"
    return $?
  fi

  local compact_response
  compact_response=$(tr -d '\r\n' <<< "${json_response}")
  [[ "${compact_response}" =~ ^[[:space:]]*\{ ]] && [[ "${compact_response}" =~ \"success\"[[:space:]]*:[[:space:]]*true ]]
}

# Whether an answer holds a problem, read without jq: the ones of
# print_rest_response_as_problem_lines, plus an answer without success:true.
# A quote inside a JSON string is escaped, so text never looks like a key here.
function rest_response_has_problems() {
  local compact_response
  compact_response=$(tr -d '\r\n' <<< "$1")
  local list_pattern='"(user_errors|errors)"[[:space:]]*:[[:space:]]*\[[[:space:]]*[^][:space:]]'
  local status_pattern='"status"[[:space:]]*:[[:space:]]*"(WARNING|ERROR)"'
  [[ "${compact_response}" =~ ${list_pattern} ]] \
    || [[ "${compact_response}" =~ ${status_pattern} ]] \
    || ! rest_response_succeeded "$1"
}

# Prints every problem of a JSON answer as a problem line and sets
# REST_ERRORS_FOUND when there is one. Compile problems (ORA-24344, statements
# left INCOMPLETE) arrive with success:true, so both kinds of answer are read:
#  - user_errors of a log entry, and the errors array of compileschema
#  - a WARNING or ERROR entry without user_errors gets one line from its
#    error_message, at its file_name (an included file) or at the file sent
#  - an answer without success:true that has no ERROR entry (an export error,
#    a rejected request) gets one line from its message
function print_rest_response_as_problem_lines() {
  local json_response="$1"
  local default_fileinfo="${DBFLOW_WSPACE:-unknown}:1:1"

  # without jq (token-only mode) the answer itself is shown
  if ! command -v jq >/dev/null 2>&1; then
    [[ -z "${json_response}" ]] || echo "${json_response}"
    if rest_response_has_problems "${json_response}"; then
      REST_ERRORS_FOUND=1
      print_rest_status_message "error" "Error" "the answer holds problems, jq is needed to show them as problem lines"
    fi
    return 0
  fi

  local parsed_lines
  if ! parsed_lines=$(jq -r --arg default_file "${default_fileinfo}" '
      def oneline: tostring | gsub("[\\r\\n\\t]+"; " ");
      def problem($file): [
        ((.attribute // "ERROR") | ascii_upcase),
        (.typeid // "ORA-24344"),
        (.fileinfo // $file),
        ((.errtext // "Compilation error") | oneline)
      ];
      def ora_code: (. // "") | (capture("^(?<code>ORA-[0-9]+)").code) // null;
      . as $response
      | (if $response.code != null then ($response.code | tostring) else "ORA-ERROR" end) as $code
      | [
          (.log_results[]?
            | (if (.file_name // "") != "" then .file_name + ":1:1" else $default_file end) as $file
            | if ((.user_errors // []) | length) > 0 then
                (.user_errors[] | problem($file))
              elif .status == "WARNING" then
                ["WARNING", ((.error_message | ora_code) // .statement_type // "-"), $file, ((.error_message // "Compilation error") | oneline)]
              elif .status == "ERROR" then
                ["ERROR", ((.error_message | ora_code) // $code), $file, ((.error_message // $response.message // "Compilation error") | oneline)]
              else empty end),
          (.errors[]? | problem("unknown:1:1")),
          (if .success != true and ([.log_results[]? | select(.status == "ERROR")] | length) == 0 then
            # a rejected request has the reason phrase in "error" and the HTTP status in "status"
            (if (.error | type) == "string" and .status != null then "HTTP-\(.status)" else $code end) as $code
            | ["ERROR", $code, $default_file, ((.message // .error_description // .error // "request failed") | oneline)]
          else empty end)
        ]
      | .[]
      | @tsv
    ' <<< "${json_response}" 2>/dev/null); then
    [[ -z "${json_response}" ]] || echo "${json_response}"
    return 0
  fi

  [[ -n "${parsed_lines}" ]] || return 0

  REST_ERRORS_FOUND=1
  local attribute code fileinfo errtext
  while IFS=$'\t' read -r attribute code fileinfo errtext; do
    [[ -n "${attribute}" ]] || continue
    print_problem_line "${attribute}" "${code}" "${fileinfo}" "${errtext}"
  done <<< "${parsed_lines}"
}

# Every REST request goes through here: --compressed and the browser headers
# (Akamai in front of oracleapex.com blocks a request without them) and
# REST_PROXY. Headers and proxy, which may hold secrets, reach curl as a
# config on stdin (--config -), never as arguments: the process list shows
# arguments. So the caller must not use curl's stdin itself.
function rest_curl() {
  local -a headers=(
    "user-agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36"
    "accept-language: en-US,en;q=0.9"
    "sec-fetch-dest: document"
    "sec-fetch-mode: navigate"
    "sec-fetch-site: none"
    "sec-fetch-user: ?1"
  )
  local -a args=()
  while [[ $# -gt 0 ]]; do
    if [[ "$1" == "--header" ]] && [[ $# -gt 1 ]]; then
      headers+=( "$2" )
      shift 2
    else
      args+=( "$1" )
      shift
    fi
  done

  local config=""
  local header
  for header in "${headers[@]}"; do
    # a line break would end the config line and start another directive
    if rest_has_line_break "${header}"; then
      print_rest_status_message "error" "Error" "the ${header%%:*} header holds a line break" >&2
      return 1
    fi
    config+="header = $(rest_curl_config_value "${header}")"$'\n'
  done

  if [[ -n "${REST_PROXY}" ]]; then
    if rest_has_line_break "${REST_PROXY}"; then
      print_rest_status_message "error" "Error" "REST_PROXY holds a line break" >&2
      return 1
    fi
    config+="proxy = $(rest_curl_config_value "${REST_PROXY}")"$'\n'
  fi

  printf '%s' "${config}" | curl --config - --compressed "${args[@]}"
}

function rest_has_line_break() {
  [[ "$1" == *$'\n'* || "$1" == *$'\r'* ]]
}

# quotes a value for a curl config file
function rest_curl_config_value() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  printf '"%s"' "${value}"
}

# only FALSE (case ignored) turns OAuth off
function rest_uses_oauth() {
  [[ "$(tr '[:lower:]' '[:upper:]' <<< "${REST_USES_OAUTH}")" != "FALSE" ]]
}

# Stops before the first request when the credentials would go out unencrypted,
# or when the client token is missing or a secret holds a line break.
function check_rest_settings() {
  local name
  local value
  local -a url_names=( REST_SQL_URL )
  local -a secret_names=( REST_CLIENT_TOKEN )
  if rest_uses_oauth; then
    url_names+=( REST_OAUTH_TOKEN_URL )
    secret_names+=( DBFLOW_DBPASS )
  fi

  if [[ "$(tr '[:lower:]' '[:upper:]' <<< "${REST_ALLOW_HTTP}")" != "TRUE" ]]; then
    for name in "${url_names[@]}"; do
      value="$(tr '[:upper:]' '[:lower:]' <<< "${!name}")"
      if [[ "${value}" == http://* ]]; then
        print_rest_status_message "error" "Error" "${name} uses http://, which sends the credentials unencrypted: use https://, or set REST_ALLOW_HTTP=TRUE to allow it"
        return 1
      fi
    done
  fi

  if [[ -z "${REST_CLIENT_TOKEN}" ]]; then
    print_rest_status_message "error" "Error" "The client token is missing: set REST_CLIENT_TOKEN to the value the rest_compile install script printed"
    return 1
  fi

  for name in "${secret_names[@]}"; do
    if rest_has_line_break "${!name}"; then
      print_rest_status_message "error" "Error" "${name/DBFLOW_DBPASS/REST_OAUTH_BASIC_B64} holds a line break"
      return 1
    fi
  done
}

function ensure_rest_access_token() {
  local now
  now=$(date +%s)

  if [[ -n "${REST_ACCESS_TOKEN:-}" ]] && [[ ${REST_ACCESS_TOKEN_EXPIRES_AT:-0} -gt $((now + REST_TOKEN_EXPIRY_SAFETY_SECONDS)) ]]; then
    return 0
  fi

  if ! command -v jq >/dev/null 2>&1; then
    print_rest_status_message "error" "Error" "REST OAuth requires jq to parse token response"
    return 1
  fi

  print_rest_status_message "info" "Request" "Token from ${REST_OAUTH_TOKEN_URL}"

  local token_response
  token_response=$(rest_curl -sS \
    --connect-timeout "${REST_CONNECT_TIMEOUT}" \
    --max-time "${REST_TOKEN_MAX_TIME}" \
    --header "Authorization: Basic ${DBFLOW_DBPASS}" \
    --data "grant_type=client_credentials" \
    "${REST_OAUTH_TOKEN_URL}")
  local token_rc=$?

  if [[ ${token_rc} -ne 0 ]]; then
    [[ -z "${token_response}" ]] || print_rest_status_message "error" "Error" "$(rest_answer_text "${token_response}")"
    print_rest_status_message "error" "Error" "Failed to get OAuth access token from ${REST_OAUTH_TOKEN_URL}"
    return ${token_rc}
  fi

  local access_token
  local expires_in
  access_token=$(jq -r '.access_token // empty' <<< "${token_response}" 2>/dev/null)
  expires_in=$(jq -r '.expires_in // 3600' <<< "${token_response}" 2>/dev/null)

  if [[ -z "${access_token}" ]]; then
    [[ -z "${token_response}" ]] || print_rest_status_message "error" "Error" "$(rest_answer_text "${token_response}")"
    print_rest_status_message "error" "Error" "OAuth token response did not contain access_token"
    return 1
  fi

  if [[ ! "${expires_in}" =~ ^[0-9]+$ ]]; then
    expires_in=3600
  fi

  REST_ACCESS_TOKEN="${access_token}"
  REST_ACCESS_TOKEN_EXPIRES_AT=$((now + expires_in))

  return 0
}

# Builds custom REST_HEADER_* variables, the client token and with OAuth the
# Bearer token (requested when needed) into the global REST_AUTH_CURL_ARGS
# array (no nameref: must work with bash 3.2 on macOS). Fails before any
# request when check_rest_settings refuses the settings.
REST_AUTH_CURL_ARGS=()
function rest_build_auth_headers() {
  REST_AUTH_CURL_ARGS=()

  check_rest_settings || return 1

  local header_var
  while IFS= read -r header_var; do
    local header_value="${!header_var}"
    if [[ -n "${header_value}" ]]; then
      REST_AUTH_CURL_ARGS+=( --header "${header_value}" )
    fi
  done < <(compgen -A variable REST_HEADER_ | sort)

  REST_AUTH_CURL_ARGS+=( --header "x-dbflow-token: ${REST_CLIENT_TOKEN}" )

  if rest_uses_oauth; then
    ensure_rest_access_token || return 1
    REST_AUTH_CURL_ARGS+=( --header "Authorization: Bearer ${REST_ACCESS_TOKEN}" )
  fi
}

# An answer that is not JSON, to be shown. Of an HTML page only its text, in
# one line: to a browser's user-agent (see rest_curl) ORDS answers its own
# errors (a wrong URL, a refused access token) as a page of 450 KB.
function rest_answer_text() {
  if [[ ! "$1" =~ ^[[:space:]]*\< ]]; then
    printf '%s\n' "$1"
    return 0
  fi
  printf '%s' "$1" | LC_ALL=C awk '
    BEGIN { RS = "<" }
    {
      tag = tolower($0)
      if (tag ~ /^(style|script|title|footer)[^a-z]/) skip = 1
      else if (tag ~ /^\/(style|script|title|footer)[^a-z]/) skip = 0
      if (skip) next
      text = substr($0, index($0, ">") + 1)
      gsub(/[[:space:]]+/, " ", text)
      gsub(/^ | $/, "", text)
      if (text != "") line = line (line == "" ? "" : " ") text
    }
    END { print substr(line, 1, 1000) }
  '
}

# renders an answer that is no success: JSON as problem lines, anything else
# (a proxy or ORDS error page) as its text, with its HTTP status
function print_rest_failure() {
  local endpoint="$1"
  local http_code="$2"
  local response="$3"

  REST_ERRORS_FOUND=1
  echo
  if [[ "${response}" =~ ^[[:space:]]*\{ ]]; then
    print_rest_response_as_problem_lines "${response}"
  else
    [[ -z "${response}" ]] || rest_answer_text "${response}"
    print_rest_status_message "error" "Error" "request to ${REST_SQL_URL}/${endpoint} failed with HTTP status ${http_code}"
  fi
  echo
}

# POST to ${REST_SQL_URL}/<endpoint> expecting a JSON response, with the given
# ZIP file as payload (empty: none). Extra arguments are passed as additional
# "key:value" request headers. The response body is stored in REST_LAST_RESPONSE.
# Succeeds only on success:true. Problems are printed as problem lines in both
# cases, compile problems alone don't make it fail (see REST_ERRORS_FOUND).
function rest_post_json() {
  local endpoint="$1"
  local payload_file="$2"
  shift 2
  REST_LAST_RESPONSE=""

  rest_build_auth_headers || return 1

  local -a curl_args
  curl_args=(
    -sS
    --connect-timeout "${REST_CONNECT_TIMEOUT}"
    --max-time "${REST_COMPILE_MAX_TIME}"
    -X POST
    "${REST_AUTH_CURL_ARGS[@]}"
  )
  if [[ -n "${payload_file}" ]]; then
    curl_args+=( --header "Content-Type:application/zip" --data-binary "@${payload_file}" )
  fi

  local hdr
  for hdr in "$@"; do
    curl_args+=( --header "${hdr}" )
  done

  print_rest_status_message "info" "Calling" "${REST_SQL_URL}/${endpoint}"

  REST_LAST_RESPONSE=$(rest_curl "${curl_args[@]}" -w $'\n%{http_code}' "${REST_SQL_URL}/${endpoint}")
  local curl_rc=$?
  local http_code="${REST_LAST_RESPONSE##*$'\n'}"
  REST_LAST_RESPONSE="${REST_LAST_RESPONSE%$'\n'*}"

  if [[ ${curl_rc} -ne 0 ]]; then
    REST_ERRORS_FOUND=1
    print_rest_status_message "error" "Error" "request to ${REST_SQL_URL}/${endpoint} failed"
    return ${curl_rc}
  fi

  if [[ ! "${http_code}" =~ ^2[0-9][0-9]$ ]] || ! rest_response_succeeded "${REST_LAST_RESPONSE}"; then
    print_rest_failure "${endpoint}" "${http_code}" "${REST_LAST_RESPONSE}"
    return 1
  fi

  echo
  print_rest_response_as_problem_lines "${REST_LAST_RESPONSE}"
}

# POST to ${REST_SQL_URL}/<endpoint> expecting a ZIP response written to the
# given target file. Extra arguments are passed as additional request headers.
# Any other answer means the server reported an error: it is printed and the
# function fails.
function rest_post_download() {
  local endpoint="$1"
  local target_file="$2"
  shift 2

  rest_build_auth_headers || return 1

  local -a curl_args
  curl_args=(
    -sS
    --connect-timeout "${REST_CONNECT_TIMEOUT}"
    --max-time "${REST_EXPORT_MAX_TIME}"
    -X POST
    -o "${target_file}"
    "${REST_AUTH_CURL_ARGS[@]}"
  )

  local hdr
  for hdr in "$@"; do
    curl_args+=( --header "${hdr}" )
  done

  print_rest_status_message "info" "Calling" "${REST_SQL_URL}/${endpoint}"

  # "<status> <content type>", the body goes to the target file
  local answer
  answer=$(rest_curl "${curl_args[@]}" -w '%{http_code} %{content_type}' "${REST_SQL_URL}/${endpoint}")
  local curl_rc=$?

  if [[ ${curl_rc} -ne 0 ]]; then
    rm -f "${target_file}"
    print_rest_status_message "error" "Error" "request to ${REST_SQL_URL}/${endpoint} failed"
    return ${curl_rc}
  fi

  if [[ "$(tr '[:upper:]' '[:lower:]' <<< "${answer}")" =~ ^2[0-9][0-9]\ application/zip ]]; then
    return 0
  fi

  # anything else (usually application/json) is an error report
  local response
  response=$(cat "${target_file}" 2>/dev/null)
  rm -f "${target_file}"
  print_rest_failure "${endpoint}" "${answer%% *}" "${response}"
  return 1
}

# Unzips an exported archive into a folder. Extra arguments are passed to
# unzip. Its exit code 1 is only a warning (e.g. an archive without files).
function rest_unzip() {
  local zip_file="$1"
  local target_dir="$2"
  shift 2

  unzip -o "$@" "${zip_file}" -d "${target_dir}"
  [[ $? -le 1 ]]
}

# Downloads an export as ZIP and unzips it into a folder of the project, which
# is created when it is missing. `what` names the exported files in the output.
# Extra arguments are passed as additional request headers.
function rest_export_to_folder() {
  local endpoint="$1"
  local target_dir="$2"
  local what="$3"
  shift 3

  local tmpzip
  tmpzip="$(mktemp "${TMPDIR:-/tmp}/dbflux-rest-${endpoint}.XXXXXX")"

  if ! rest_post_download "${endpoint}" "${tmpzip}" "$@"; then
    rm -f "${tmpzip}"
    printf "${CLR_REDBGR}Error detected on export${NC}\n"
    return 1
  fi

  printf "${CLR_LBLUE}$(date '+%d.%m.%Y %H:%M:%S') >> Unzipping exported ${what} ... ${NC}\n"
  mkdir -p "${target_dir}"
  if ! rest_unzip "${tmpzip}" "${target_dir}"; then
    rm -f "${tmpzip}"
    printf "${CLR_REDBGR}Error detected on unzipping the export${NC}\n"
    return 1
  fi
  rm -f "${tmpzip}"
  printf "${CLR_GREEN}$(date '+%d.%m.%Y %H:%M:%S') >> export done${NC}\n"
}
