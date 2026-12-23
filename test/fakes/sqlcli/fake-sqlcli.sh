#!/usr/bin/env bash
# Fake SQL client (sqlplus / SQLcl) for level B tests.
#
# Records every call and replays canned output, so the dist/shell scripts can run without a database.
# Installed under the names "sqlplus" and "sql" by src/test/helpers/fakeSqlClient.ts.
#
#   FAKE_SQLCLI_DIR        directory the calls are recorded into (required)
#   FAKE_SQLCLI_NAME       name the client was called by (set by the wrapper)
#   FAKE_SQLCLI_OUTPUT     file printed to stdout on every call (optional)
#   FAKE_SQLCLI_EXIT       exit code of every call (default 0)
#   FAKE_SQLCLI_OUTPUT_<n> / FAKE_SQLCLI_EXIT_<n> override them for call number n (1-based)
#
# Call n writes <n>.name, <n>.argv (arguments separated by NUL), <n>.stdin and <n>.cwd (working directory).

dir="${FAKE_SQLCLI_DIR:?FAKE_SQLCLI_DIR is not set}"
mkdir -p "${dir}"

n=1
while [[ -e "${dir}/${n}.argv" ]]; do
  n=$((n + 1))
done

printf '%s' "${FAKE_SQLCLI_NAME:-$(basename "$0")}" > "${dir}/${n}.name"
if [[ $# -gt 0 ]]; then
  printf '%s\0' "$@" > "${dir}/${n}.argv"
else
  : > "${dir}/${n}.argv"
fi
cat > "${dir}/${n}.stdin"
pwd -P > "${dir}/${n}.cwd"

output_var="FAKE_SQLCLI_OUTPUT_${n}"
exit_var="FAKE_SQLCLI_EXIT_${n}"
output="${!output_var:-${FAKE_SQLCLI_OUTPUT:-}}"
code="${!exit_var:-${FAKE_SQLCLI_EXIT:-0}}"

if [[ -n "${output}" ]]; then
  cat "${output}"
fi

exit "${code}"
