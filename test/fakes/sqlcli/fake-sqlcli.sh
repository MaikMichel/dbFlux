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
# A script file on stdin (@file, @"file") that doesn't exist: SP2-0310, and the client goes on unless
# "whenever oserror exit" came before it, like the real clients.
#
# As SQLcl it prints the warning the real one prints to stdout for a LONG setting of 9999999 or more.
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

if [[ "${FAKE_SQLCLI_NAME:-}" == "sql" ]] && grep -qiE '^[[:space:]]*set long ([1-9][0-9]{7,}|9{7})[[:space:]]*$' "${dir}/${n}.stdin"; then
  printf '\nWarning: This LONG setting may cause Java memory problems.\nIt is recommended to reduce the setting and/or increase the memory available to Java.\n'
fi

if [[ -n "${output}" ]]; then
  cat "${output}"
fi

oserror=""
while IFS= read -r line || [[ -n "${line}" ]]; do
  if [[ "${line}" =~ ^[[:space:]]*[Ww][Hh][Ee][Nn][Ee][Vv][Ee][Rr][[:space:]]+[Oo][Ss][Ee][Rr][Rr][Oo][Rr][[:space:]]+[Ee][Xx][Ii][Tt] ]]; then
    oserror="exit"
  elif [[ "${line}" =~ ^[[:space:]]*@(\"[^\"]+\"|[^[:space:]@]+) ]]; then
    file="${BASH_REMATCH[1]//\"/}"
    if [[ ! -e "${file}" ]]; then
      printf 'SP2-0310: unable to open file "%s"\n' "${file}"
      [[ -z "${oserror}" ]] || exit 1
    fi
  fi
done < "${dir}/${n}.stdin"

exit "${code}"
