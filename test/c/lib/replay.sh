#!/usr/bin/env bash
# Level C replay of an environment snapshot (GLOSSARY.md), the bash twin of runSnapshotScript in
# src/test/helpers/environmentSnapshot.ts: the snapshot's script from dist/shell runs with the
# snapshot's DBFLOW_* environment, its {{NAME}} placeholders filled with the values of this run.
# Keys that are null in the snapshot are left out, like level B does.
#
# Sourced by test/c/lib/job.sh (in the runner) and by the level B test that keeps the two replays
# in step (src/test/suite/b/levelCReplay.test.ts). Needs jq and bash 3.2+.
#
#   replay_env <snapshot.json> <values.json>
#     prints the filled environment as KEY=VALUE, each followed by a NUL byte; fails naming the
#     placeholder when values.json has no value for it
#   replay_script <snapshot.json> <values.json>
#     prints the filled script name (relative to dist/shell)
#   replay_args <snapshot.json> <values.json>
#     prints the filled args, each followed by a NUL byte, without the double quotes VS Code's
#     task shell removes (like resolveSnapshotArgs); nothing when the snapshot has no args
#   replay_snapshot <snapshot.json> <values.json> <cwd> [KEY=VALUE...]
#     runs the script in <cwd> with only the filled environment, the KEY=VALUE overrides (they
#     win, as the fakes' env does in level B) and PATH, HOME, TMPDIR, USER, LOGNAME, SHELL, TERM
#     from the caller; stdin is closed. Returns the script's exit code.

REPLAY_DBFLUX_DIR="${REPLAY_DBFLUX_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}"
REPLAY_SHELL_DIR="${REPLAY_DBFLUX_DIR}/dist/shell"

# jq filter: fill every {{NAME}} of a string from the values file ($vals of --slurpfile), error on
# a missing value
# shellcheck disable=SC2016 # a jq program, not shell
REPLAY_FILL='def fill(where): gsub("\\{\\{(?<n>[A-Z0-9_]+)\\}\\}";
  .n as $n | if ($vals[0] | has($n)) then $vals[0][$n] else error("no value for placeholder {{\($n)}} in \(where)") end);'

replay_env() {
  jq -j --slurpfile vals "$2" "${REPLAY_FILL}"'
    .cell as $cell
    | .env | to_entries[] | select(.value != null) | .key as $key
    | "\($key)=\(.value | fill("\($cell): \($key)"))\u0000"' "$1"
}

replay_script() {
  jq -r --slurpfile vals "$2" "${REPLAY_FILL}"'.script | fill("script")' "$1"
}

replay_args() {
  jq -j --slurpfile vals "$2" "${REPLAY_FILL}"'
    (.args // [])[] | fill("args") | (if test("^\".*\"$") then .[1:-1] else . end) | "\(.)\u0000"' "$1"
}

replay_snapshot() {
  local snapshot=$1 values=$2 cwd=$3 script entry key
  shift 3
  local env=()
  for key in PATH HOME TMPDIR USER LOGNAME SHELL TERM; do
    [[ -z "${!key+x}" ]] || env+=("${key}=${!key}")
  done
  script="$(replay_script "${snapshot}" "${values}")" || return 1
  # read through a file, so a failing jq (a missing placeholder) fails the replay
  local filled
  filled="$(mktemp "${TMPDIR:-/tmp}/replay_env.XXXXXX")" || return 1
  if ! replay_env "${snapshot}" "${values}" > "${filled}"; then
    rm -f "${filled}"
    return 1
  fi
  while IFS= read -r -d '' entry; do
    env+=("${entry}")
  done < "${filled}"
  rm -f "${filled}"
  env+=("$@")
  local args=()
  while IFS= read -r -d '' entry; do
    args+=("${entry}")
  done < <(replay_args "${snapshot}" "${values}")
  (cd "${cwd}" && env -i "${env[@]}" bash "${REPLAY_SHELL_DIR}/${script}" ${args[@]+"${args[@]}"} < /dev/null)
}
