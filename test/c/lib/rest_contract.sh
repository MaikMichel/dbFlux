#!/usr/bin/env bash
# The contract of the fake rest_compile (GLOSSARY.md): the same requests, compared with the same
# fixtures of test/fakes/rest_compile/, run against
#   - the real rest_compile and ORDS, by test/c/cells/restContract.sh (level C)
#   - the fake, by src/test/suite/b/restContract.test.ts (level B)
# so a fixture or a rule of the fake that the real one doesn't share fails in one of the two.
#
# An answer matches when its HTTP status, content type and body do. A JSON body must have the same
# keys, value types and values as the fixture, nested ones too; of a volatile value (times, ids,
# versions, generated names) only the type counts. An HTML page must show the same text to the
# scripts (rest_answer_text of dist/shell/_rest_lib.sh), a ZIP must hold the file they look for.
#
#   contract_cases <oauth|token>         the case ids of the credential mode, in the order to run them
#   contract_case <id>                   runs one case; prints the difference and returns 1
#   contract_fixture_report <oauth|token>
#     one line per fixture: compared by a case of CONTRACT_DIR, or "NOT COMPARED" with the reason;
#     returns 1 for a fixture that is neither
#
# Needs curl, jq, zip, unzip and bash 3.2+. The caller sets:
CONTRACT_SQL_URL="${CONTRACT_SQL_URL:-}"            # REST_SQL_URL
CONTRACT_TOKEN_URL="${CONTRACT_TOKEN_URL:-}"        # REST_OAUTH_TOKEN_URL
CONTRACT_AUTH="${CONTRACT_AUTH:-}"                  # oauth, or token (behind the proxy)
CONTRACT_CLIENT_TOKEN="${CONTRACT_CLIENT_TOKEN:-}"  # REST_CLIENT_TOKEN
CONTRACT_BASIC_B64="${CONTRACT_BASIC_B64:-}"        # REST_OAUTH_BASIC_B64
CONTRACT_APP_ID="${CONTRACT_APP_ID:-}"              # the app that case impapp creates
CONTRACT_APP_FILE="${CONTRACT_APP_FILE:-}"          # its export in one file, with a static file and a plugin
CONTRACT_DIR="${CONTRACT_DIR:-}"                    # keeps the answers and compared.txt

CONTRACT_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONTRACT_FIXTURES="${CONTRACT_LIB_DIR}/../../fakes/rest_compile"

# the package the compile cases create, named demo_pkg in the fixtures: the project's own demo_pkg stays as it is
CONTRACT_PACKAGE=demo_contract_pkg
CONTRACT_PLUGIN=DBFLUX.CONTRACT

contract_cases() {
  cat <<'CASES'
get-compile
client-token-missing
client-token-wrong
oauth-token-refused
CASES
  if [[ $1 == "oauth" ]]; then
    cat <<'CASES'
oauth-token
access-token-missing
access-token-wrong-browser
access-token-missing-unknown-endpoint
CASES
  fi
  cat <<'CASES'
unknown-endpoint
unknown-endpoint-browser
get-on-post-endpoint
get-on-post-endpoint-browser
compile-error
compile-problems
compileschema-problems
compile-success
compileschema-success
compileschema-warnings-refused
compileschema-warnings-underscore
impapp-other-schema
impapp-other-workspace
impapp
expapp
expapp-unknown-app
expplugin
expstatics
exppluginfiles
expschema
exprest
rmstaticfile
CASES
}

# why a credential mode can't get the answer of a fixture; every other one is compared
contract_not_provoked() {
  [[ $1 == "token" ]] || return 0
  cat <<'REASONS'
token.json|a token-only installation has no OAuth client, the job rest-oauth compares it
ords-401.json|a token-only installation has no OAuth privilege, the job rest-oauth compares it
ords-401.html|a token-only installation has no OAuth privilege, the job rest-oauth compares it
REASONS
}

#########################################
# requests

CONTRACT_BROWSER="user-agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"
CONTRACT_ANSWER=""   # file with the body of the last answer
CONTRACT_STATUS=""
CONTRACT_TYPE=""

# contract_curl <curl config lines> <curl args>... : one request; the headers, which hold the
# credentials, reach curl on stdin
contract_curl() {
  local config=$1 meta
  shift
  meta="$(printf '%s\n' "${config}" | curl -sS --config - --compressed --max-time 180 \
    -o "${CONTRACT_ANSWER}" -w '%{http_code} %{content_type}' "$@")" || return 1
  CONTRACT_STATUS="${meta%% *}"
  CONTRACT_TYPE="${meta#* }"
}

# contract_token <basic b64> : asks for an access token
contract_token() {
  contract_curl "header = \"Authorization: Basic $1\"" --data "grant_type=client_credentials" "${CONTRACT_TOKEN_URL}"
}

# contract_access_token : an access token, on stdout
contract_access_token() {
  CONTRACT_ANSWER="$(mktemp "${CONTRACT_DIR}/access.XXXXXX")" || return 1
  local rc=0
  contract_token "${CONTRACT_BASIC_B64}" && jq -er '.access_token' "${CONTRACT_ANSWER}" || rc=1
  rm -f "${CONTRACT_ANSWER}"
  return "${rc}"
}

# contract_send_as <bearer> <client token> <method> <endpoint> <payload file> [<header>...] :
# "-" leaves out the bearer, the client token or the payload
contract_send_as() {
  local bearer=$1 client_token=$2 method=$3 endpoint=$4 payload=$5 header config=""
  shift 5
  [[ ${bearer} == "-" ]] || config="header = \"Authorization: Bearer ${bearer}\""
  [[ ${client_token} == "-" ]] || config="${config}
header = \"x-dbflow-token: ${client_token}\""
  for header in "$@"; do
    config="${config}
header = \"${header}\""
  done
  local args=(-X "${method}")
  if [[ ${payload} != "-" ]]; then
    args+=(--data-binary "@${payload}")
    config="${config}
header = \"Content-Type: application/zip\""
  fi
  contract_curl "${config}" "${args[@]}" "${CONTRACT_SQL_URL}/${endpoint}"
}

# contract_send <method> <endpoint> <payload file> [<header>...] : with the right credentials
contract_send() {
  local bearer="-"
  if [[ ${CONTRACT_AUTH} == "oauth" ]]; then
    bearer="$(contract_access_token)" || { echo "no access token from ${CONTRACT_TOKEN_URL}"; return 1; }
    CONTRACT_ANSWER="${CONTRACT_DIR}/${CONTRACT_ID}.answer"
  fi
  contract_send_as "${bearer}" "${CONTRACT_CLIENT_TOKEN}" "$@"
}

# contract_compile <file name> : POST compile of the script on stdin, zipped as rest_compile.sh does
contract_compile() {
  # rest_compile finds the errors of a package by its file name
  local name=${1/demo_pkg/${CONTRACT_PACKAGE}} dir="${CONTRACT_DIR}/${CONTRACT_ID}.payload"
  rm -rf "${dir}"
  mkdir -p "${dir}/$(dirname "${name}")" || return 1
  sed "s/demo_pkg/${CONTRACT_PACKAGE}/g" > "${dir}/${name}"
  (cd "${dir}" && zip -q payload.zip "${name}") || return 1
  contract_send POST compile "${dir}/payload.zip" "file-name: ${name}"
}

# contract_preview <fixture> : the script whose answer the fixture is; a PL/SQL unit ends at a "/" line, which the
# preview leaves out
contract_preview() {
  jq -r '.log_results[0] | .statement_preview + (if .statement_type then ["/"] else [] end) | join("\n")' "${CONTRACT_FIXTURES}/$1"
}

#########################################
# comparisons

contract_fail() {
  echo "$*"
  echo "--- the answer (HTTP ${CONTRACT_STATUS}, ${CONTRACT_TYPE}):"
  LC_ALL=C tr -cd '[:print:][:space:]' < "${CONTRACT_ANSWER}" | head -c 3000
  echo
  return 1
}

expect_answer() {
  [[ "${CONTRACT_STATUS} ${CONTRACT_TYPE}" == "$1 $2" ]] \
    || contract_fail "expected HTTP $1, $2, got HTTP ${CONTRACT_STATUS}, ${CONTRACT_TYPE}"
}

# contract_leaves <json file> <volatile regex> : one line per value: path, type and value. A path that
# matches the regex gets no value, and one line for all elements of its array.
contract_leaves() {
  sed "s/${CONTRACT_PACKAGE}/demo_pkg/g;s/$(contract_upper "${CONTRACT_PACKAGE}")/DEMO_PKG/g" "$1" | jq -r --arg volatile "$2" '
    . as $doc
    | paths((type != "object" and type != "array") or length == 0) as $path
    | ($doc | getpath($path)) as $value
    | ($path | map(tostring) | join(".")) as $name
    | if ($volatile != "" and ($name | test($volatile)))
      then "\($path | map(if type == "number" then "*" else . end) | join(".")): \($value | type)"
      else "\($name): \($value | type) \($value | tojson)" end' | LC_ALL=C sort -u
}

contract_upper() { tr '[:lower:]' '[:upper:]' <<< "$1"; }

# expect_json <status> <fixture> <volatile regex> [<content type>]
expect_json() {
  local status=$1 fixture=$2 volatile=$3 type=${4:-application/json} difference
  expect_answer "${status}" "${type}" || return 1
  jq -e . "${CONTRACT_ANSWER}" > /dev/null 2>&1 || { contract_fail "the answer is no JSON"; return 1; }
  difference="$(diff <(contract_leaves "${CONTRACT_FIXTURES}/${fixture}" "${volatile}") <(contract_leaves "${CONTRACT_ANSWER}" "${volatile}"))" \
    || { contract_fail "the answer differs from ${fixture} (< fixture, > answer):
${difference}"; return 1; }
  echo "${fixture}" >> "${CONTRACT_DIR}/compared.txt"
}

# expect_message <text> : the "message" of the answer holds the text
expect_message() {
  jq -e --arg text "$1" '.message | contains($text)' "${CONTRACT_ANSWER}" > /dev/null \
    || contract_fail "the message doesn't hold: $1"
}

# contract_page_text <html file> : what the scripts show of an error page, without its volatile values
contract_page_text() {
  # shellcheck source=/dev/null
  (source "${CONTRACT_LIB_DIR}/../../../dist/shell/_rest_lib.sh" && rest_answer_text "$(cat "$1")") \
    | sed -E 's/(Request ID: )[^ ]+/\1*/;s/(Request Timestamp: )[^ ]+/\1*/'
}

# expect_page <status> <fixture>
expect_page() {
  local difference
  expect_answer "$1" "text/html" || return 1
  difference="$(diff <(contract_page_text "${CONTRACT_FIXTURES}/$2") <(contract_page_text "${CONTRACT_ANSWER}"))" \
    || { contract_fail "the text of the page differs from $2 (< fixture, > answer):
${difference}"; return 1; }
  echo "$2" >> "${CONTRACT_DIR}/compared.txt"
}

# expect_zip <file name> : an archive with this file, as the export scripts unzip it
expect_zip() {
  local names
  expect_answer 200 application/zip || return 1
  names="$(unzip -Z1 "${CONTRACT_ANSWER}" 2>&1)" || { contract_fail "the answer is no ZIP with files: ${names}"; return 1; }
  grep -Fx -- "$1" <<< "${names//${CONTRACT_PACKAGE}/demo_pkg}" > /dev/null \
    || { echo "the archive holds no $1, only: ${names}"; return 1; }
}

#########################################
# the cases

contract_case() {
  local package_file=db/demo/sources/packages/demo_pkg.pks
  CONTRACT_ID=$1
  CONTRACT_ANSWER="${CONTRACT_DIR}/${CONTRACT_ID}.answer"
  mkdir -p "${CONTRACT_DIR}" || return 1
  local app="app-id: ${CONTRACT_APP_ID}" bearer="-"
  case "${CONTRACT_ID}" in
    get-compile)
      contract_send GET compile - && expect_json 200 get-compile.json '^version$' ;;
    # ORDS checks the access token first, so these two get a right one
    client-token-missing|client-token-wrong)
      local wrong="-"
      [[ ${CONTRACT_ID} != "client-token-wrong" ]] || wrong="wrong-client-token"
      if [[ ${CONTRACT_AUTH} == "oauth" ]]; then
        bearer="$(contract_access_token)" || return 1
        CONTRACT_ANSWER="${CONTRACT_DIR}/${CONTRACT_ID}.answer"
      fi
      contract_send_as "${bearer}" "${wrong}" GET compile - && expect_json 401 rejected-401.json '' ;;
    oauth-token)
      contract_token "${CONTRACT_BASIC_B64}" && expect_json 200 token.json '^access_token$' ;;
    # client:secret, which no installation has. ORDS answers the same without any OAuth client.
    oauth-token-refused)
      contract_token "Y2xpZW50OnNlY3JldA==" && expect_json 401 token-401.json '' ;;
    access-token-missing)
      contract_send_as - "${CONTRACT_CLIENT_TOKEN}" POST compile - \
        && expect_json 401 ords-401.json '^instance$' application/problem+json ;;
    access-token-wrong-browser)
      contract_send_as wrong-access-token "${CONTRACT_CLIENT_TOKEN}" POST compile - "${CONTRACT_BROWSER}" \
        && expect_page 401 ords-401.html ;;
    access-token-missing-unknown-endpoint)
      contract_send_as - "${CONTRACT_CLIENT_TOKEN}" POST unknown - \
        && expect_json 404 ords-404.json '^instance$' application/problem+json ;;
    unknown-endpoint)
      contract_send POST unknown - && expect_json 404 ords-404.json '^instance$' application/problem+json ;;
    unknown-endpoint-browser)
      contract_send POST unknown - "${CONTRACT_BROWSER}" && expect_page 404 ords-404.html ;;
    get-on-post-endpoint)
      contract_send GET expapp - && expect_json 405 ords-405.json '^instance$' application/problem+json ;;
    get-on-post-endpoint-browser)
      contract_send GET expapp - "${CONTRACT_BROWSER}" && expect_page 405 ords-405.html ;;
    compile-error)
      contract_compile "${package_file}" < <(contract_preview post-compile-error.json) \
        && expect_json 200 post-compile-error.json '^timestamp$|duration_ms$|^stackTrace\.' ;;
    compile-problems)
      contract_compile "${package_file}" < <(contract_preview post-compile-problems.json) \
        && expect_json 200 post-compile-problems.json 'duration_ms$' ;;
    # the package of compile-problems
    compileschema-problems)
      contract_send POST compileschema - "compile-all: FALSE" "db-folder: db" "enable-warnings;" "warning-string: NIX" "warning-excludes: -1" \
        && expect_json 200 post-compileschema-problems.json 'duration_ms$' ;;
    compile-success)
      contract_compile "${package_file}" <<< $'create or replace package demo_pkg is\n  procedure run;\nend demo_pkg;\n/' \
        && expect_json 200 post-compile-success.json 'duration_ms$' ;;
    compileschema-success)
      contract_send POST compileschema - "compile-all: FALSE" "db-folder: db" "enable-warnings: ENABLE:ALL,DISABLE:(5050,6009)" \
        "warning-string: NIX" "warning-excludes: -1" \
        && expect_json 200 post-compileschema-success.json 'duration_ms$' ;;
    compileschema-warnings-refused)
      contract_send POST compileschema - "enable-warnings: not valid" && expect_json 400 rejected-400.json '' ;;
    # the proxy of token-only mode drops the header, so nothing is refused
    compileschema-warnings-underscore)
      contract_send POST compileschema - "enable_warnings: not valid" || return 1
      if [[ ${CONTRACT_AUTH} == "oauth" ]]; then
        expect_json 400 rejected-400.json ''
      else
        expect_json 200 post-compileschema-success.json 'duration_ms$'
      fi ;;
    impapp-other-schema)
      contract_send POST impapp "${CONTRACT_APP_FILE}" "target-app-id: ${CONTRACT_APP_ID}" "target-schema: OTHER" \
        && expect_json 400 rejected-400.json '^message$' \
        && expect_message "target_schema OTHER is not allowed: rest_compile imports only into its own schema DEMO" ;;
    impapp-other-workspace)
      contract_send POST impapp "${CONTRACT_APP_FILE}" "target-app-id: ${CONTRACT_APP_ID}" "target-workspace: OTHER" \
        && expect_json 400 rejected-400.json '^message$' \
        && expect_message "target_workspace OTHER is not allowed: rest_compile imports only into its own workspace DEMO" ;;
    # the third log line names the app id
    impapp)
      contract_send POST impapp "${CONTRACT_APP_FILE}" "target-app-id: ${CONTRACT_APP_ID}" \
        && expect_json 200 post-impapp-success.json '^logs\.2$' ;;
    expapp)
      contract_send POST expapp - "${app}" "export-options: -split -skipExportDate" \
        && expect_zip "f${CONTRACT_APP_ID}/install.sql" ;;
    expapp-unknown-app)
      contract_send POST expapp - "app-id: 99999999" \
        && expect_json 200 export-error.json '^timestamp$|^stackTrace\.' ;;
    expplugin)
      contract_send POST expplugin - "${app}" "plugin-name: ${CONTRACT_PLUGIN}" && expect_zip "f${CONTRACT_APP_ID}.sql" ;;
    expstatics)
      contract_send POST expstatics - "${app}" "file-name: css/demo.css" && expect_zip css/demo.css ;;
    exppluginfiles)
      contract_send POST exppluginfiles - "${app}" "plugin-name: ${CONTRACT_PLUGIN}" "file-name: js/demo.js" && expect_zip js/demo.js ;;
    # the package of compile-success
    expschema)
      contract_send POST expschema - "folder: sources/packages" "file-name: ${CONTRACT_PACKAGE}.pks" "grants-with-object: false" \
        && expect_zip sources/packages/demo_pkg.pks ;;
    exprest)
      contract_send POST exprest - "module-name: demo" && expect_zip demo.module.sql ;;
    rmstaticfile)
      contract_send POST rmstaticfile - "${app}" "file-name: css/demo.css" "file-ext: css" \
        && expect_json 200 post-rmstaticfile-success.json '' ;;
    *)
      echo "no contract case ${CONTRACT_ID}"
      return 1 ;;
  esac
}

contract_fixture_report() {
  local file name reason rc=0
  for file in "${CONTRACT_FIXTURES}"/*; do
    name="$(basename "${file}")"
    reason="$(contract_not_provoked "$1" | sed -n "s/^${name}|//p")"
    if grep -Fx -- "${name}" "${CONTRACT_DIR}/compared.txt" > /dev/null 2>&1; then
      if [[ -n "${reason}" ]]; then
        echo "${name}: a case compared it, so drop its reason in contract_not_provoked (${reason})"
        rc=1
      else
        echo "compared: ${name}"
      fi
    elif [[ -n "${reason}" ]]; then
      echo "NOT COMPARED: ${name}: ${reason}"
    else
      echo "${name}: no case compared it and contract_not_provoked gives no reason"
      rc=1
    fi
  done
  return "${rc}"
}
