#!/usr/bin/env bash
# The skip rule of the release gate ("Test architecture for levels A, B and C", #38): a level C
# cell may be skipped only while the ticket it names is open. Reads the output of test/c/run.sh
# and checks every "#<n>" of its "SKIP - cell" lines with gh (GH_TOKEN, issues: read).
#
#   test/c/ci/check-skips.sh <run.sh output>
#
# Prints one line per ticket. Exits 0 when every named ticket is open (or nothing was skipped),
# 1 when one is closed or cannot be read, 2 on a usage error.

log=${1:?usage: check-skips.sh <run.sh output>}
[[ -f "${log}" ]] || { echo "check-skips.sh: no file ${log}" >&2; exit 2; }

tickets="$(grep -E '^SKIP - cell ' "${log}" | grep -oE '#[0-9]+' | tr -d '#' | sort -un)"
if [[ -z "${tickets}" ]]; then
  echo "no cell was skipped"
  exit 0
fi

failed=0
for n in ${tickets}; do
  state="$(gh issue view "${n}" --json state --jq .state 2> /dev/null)"
  case "${state}" in
    OPEN)   echo "ok   - skipped cells wait for #${n}, which is open" ;;
    CLOSED) echo "FAIL - cells are skipped for #${n}, which is closed: run them, or name the ticket they wait for now"; failed=1 ;;
    *)      echo "FAIL - cells are skipped for #${n}, which gh cannot read"; failed=1 ;;
  esac
done
exit "${failed}"
