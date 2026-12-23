#!/usr/bin/env bash
# Level C of dbFlux's tests (GLOSSARY.md: test level; docs/adr/0001): the dist/shell scripts run in
# dbFlow's runner container against the db, ords and nginx of dbFlow's test harness, at the dbFlow
# ref pinned in test/dbflow.ref.
#
#   test/c/run.sh <job>               one job of test/c/jobs, e.g. sqlnet-single
#   test/c/run.sh <job>,<job>,...     these jobs, in this order, on one DB
#   test/c/run.sh --all | all         every job
#   test/c/run.sh --list <selection>  only print the selected jobs
#
# Needs Docker (with compose), bash (3.2 too) and a dbFlow checkout:
#   DBFLOW_HOME      the dbFlow checkout (required); its HEAD should be test/dbflow.ref, a
#                    different one is reported. Its tests/compose.yml and tests/versions.env start
#                    the stack, test/c/compose.yml mounts dbFlux into the runner.
#   IMAGE_PREFIX     image name prefix, default ghcr.io/maikmichel/dbflow-test- (dbFlow's)
#   HARNESS_OUT      failure folders go to <HARNESS_OUT>/<job>, default test/c/out
#   HARNESS_PROJECT  compose project name, default dbflux-c
#   HARNESS_KEEP=YES leave the containers running after the run (reused by the next run)
#   DB_TIMEOUT       seconds to wait for the DB to become healthy, default 900
#
# The images are pulled by compose when missing; CI pulls them first with dbFlow's
# tests/ci/images.sh pull. Each job runs test/c/lib/job.sh in the runner: bootstrap, then the
# cells of test/c/cells. Exits 0 when no job failed, 1 when one failed, 2 on a usage error.
# A failed job leaves its work folder and the compose logs in <HARNESS_OUT>/<job>.

C_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DBFLUX_HOME="$(cd "${C_DIR}/../.." && pwd)"
JOBS_DIR="${C_DIR}/jobs"

usage() {
  echo "usage: $0 [--list] <job>[,<job>...] | --all"
  echo "       $0 --help"
  echo
  echo "jobs:"
  all_jobs | sed 's/^/  /'
}

log() { echo "### $(date +%H:%M:%S) $*"; }

# job_value <job-file> <key> : plain KEY=value, as dbFlow's case_value
job_value() {
  sed -n "s/^$2=//p" "$1" | head -n 1
}

all_jobs() {
  local file
  for file in "${JOBS_DIR}"/*.env; do
    [[ -f "${file}" ]] && basename "${file}" .env
  done | LC_ALL=C sort
}

# select_jobs <selection> : the selected jobs, one per line; 2 for an unknown job
select_jobs() {
  local selection=$1 name selected="" unknown=""
  case "${selection}" in
    --all|all) all_jobs; return 0 ;;
  esac
  local IFS=,
  for name in ${selection}; do
    if [[ ! "${name}" =~ ^[a-z0-9-]+$ || ! -f "${JOBS_DIR}/${name}.env" ]]; then
      unknown="${unknown} ${name}"
    elif [[ ",${selected}," != *",${name},"* ]]; then
      selected="${selected:+${selected},}${name}"
    fi
  done
  if [[ -z "${selected}" || -n "${unknown}" ]]; then
    echo "run.sh: unknown job:${unknown:- (none given)}" >&2
    echo "run.sh: known jobs: $(all_jobs | tr '\n' ' ')" >&2
    return 2
  fi
  echo "${selected}" | tr ',' '\n'
}

# the pinned ref: the first line of test/dbflow.ref that is no comment
pinned_ref() {
  grep -v '^[[:space:]]*\(#\|$\)' "${DBFLUX_HOME}/test/dbflow.ref" | head -n 1 | tr -d '[:space:]'
}

# check_dbflow : DBFLOW_HOME is a dbFlow checkout with the harness; reports a HEAD other than
# the pinned ref (a tag is compared by the commit it points to)
check_dbflow() {
  if [[ -z "${DBFLOW_HOME:-}" ]]; then
    echo "run.sh: set DBFLOW_HOME to a dbFlow checkout at $(pinned_ref) (test/dbflow.ref)" >&2
    return 1
  fi
  DBFLOW_HOME="$(cd "${DBFLOW_HOME}" 2> /dev/null && pwd)"
  if [[ ! -f "${DBFLOW_HOME}/tests/compose.yml" || ! -f "${DBFLOW_HOME}/tests/versions.env" ]]; then
    echo "run.sh: DBFLOW_HOME (${DBFLOW_HOME}) has no tests/compose.yml and tests/versions.env: not a dbFlow checkout with the test harness" >&2
    return 1
  fi
  local ref head pinned
  ref="$(pinned_ref)"
  head="$(git -C "${DBFLOW_HOME}" rev-parse HEAD 2> /dev/null)"
  pinned="$(git -C "${DBFLOW_HOME}" rev-parse --verify --quiet "${ref}^{commit}" 2> /dev/null)"
  if [[ -z "${head}" || "${head}" != "${pinned}" ]]; then
    log "WARNING: DBFLOW_HOME is at ${head:-an unknown commit}, test/dbflow.ref pins ${ref}: the results hold for that dbFlow only"
  fi
  if [[ -n "$(git -C "${DBFLOW_HOME}" status --porcelain 2> /dev/null)" ]]; then
    log "WARNING: DBFLOW_HOME has uncommitted changes"
  fi
}

#########################################
# Docker, as dbFlow's tests/run.sh does it

find_compose() {
  if docker compose version > /dev/null 2>&1; then
    COMPOSE=(docker compose)
  elif command -v docker-compose > /dev/null 2>&1; then
    COMPOSE=(docker-compose)
  else
    echo "run.sh: needs Docker with compose (docker compose or docker-compose)" >&2
    return 1
  fi
}

# always with the profile cdn, so down also removes nginx
compose() {
  NGINX_TAG="$(job_value "${DBFLOW_HOME}/tests/nginx/nginx.env" NGINX_TAG)" DBFLUX_HOME="${DBFLUX_HOME}" \
  "${COMPOSE[@]}" --project-name "${HARNESS_PROJECT}" --env-file "${DBFLOW_HOME}/tests/versions.env" \
    --file "${DBFLOW_HOME}/tests/compose.yml" --file "${C_DIR}/compose.yml" --profile cdn "$@"
}

service_running() {
  local container
  container="$(compose ps -q "$1" 2> /dev/null | head -n 1)"
  [[ -n "${container}" && "$(docker inspect -f '{{.State.Running}}' "${container}" 2> /dev/null)" == "true" ]]
}

# needs_cdn <job>... : 0 if one of them is token-only REST (through nginx)
needs_cdn() {
  local name
  for name in "$@"; do
    [[ "$(job_value "${JOBS_DIR}/${name}.env" REST_AUTH)" == "token" ]] && return 0
  done
  return 1
}

# start_stack <job>... : db and runner (the runner is always (re)created with this dbFlux mounted),
# wait for the DB, then ords, and nginx for a token-only job. The run owns (and stop_stack removes)
# the stack only when db was not running.
start_stack() {
  local health="" container
  if service_running db; then
    STARTED_STACK=NO
    log "Reusing the running db of ${HARNESS_PROJECT}"
  else
    STARTED_STACK=YES
  fi
  log "Starting db and runner (${IMAGE_PREFIX}*:$(job_value "${DBFLOW_HOME}/tests/versions.env" TEST_IMAGES_TAG))"
  compose up -d db runner || return 1

  log "Waiting for the DB health check"
  container="$(compose ps -q db)"
  for _ in $(seq "$(( ${DB_TIMEOUT:-900} / 5 ))"); do
    health="$(docker inspect -f '{{.State.Health.Status}}' "${container}" 2> /dev/null)"
    [[ "${health}" == "healthy" ]] && break
    [[ "$(docker inspect -f '{{.State.Running}}' "${container}" 2> /dev/null)" == "true" ]] || break
    sleep 5
  done
  if [[ "${health}" != "healthy" ]]; then
    echo "run.sh: the DB did not become healthy (${health:-not running})" >&2
    compose logs --no-color --tail 50 db >&2
    return 1
  fi

  # ORDS starts once the DB is open, so its pool comes up at the first try (dbFlow#69)
  compose up -d ords || return 1
  if needs_cdn "$@"; then
    compose up -d nginx || return 1
  fi
}

stop_stack() {
  if [[ "${HARNESS_KEEP:-}" == "YES" ]]; then
    log "HARNESS_KEEP=YES: leaving the containers of ${HARNESS_PROJECT} running"
  elif [[ "${STARTED_STACK:-NO}" == "YES" ]]; then
    log "Removing the containers of ${HARNESS_PROJECT}"
    compose down --volumes --timeout 30 > /dev/null 2>&1
  else
    log "Leaving the containers of ${HARNESS_PROJECT} running, they ran before this run"
  fi
}

# failure_folder <job> [<note>] : the compose logs (and the note) next to the job's work folder
failure_folder() {
  local name=$1 note=${2:-}
  mkdir -p "${HARNESS_OUT}/${name}"
  [[ -z "${note}" ]] || echo "${note}" > "${HARNESS_OUT}/${name}/run.txt"
  compose logs --no-color --timestamps > "${HARNESS_OUT}/${name}/compose.log" 2>&1
  echo "failure folder: ${HARNESS_OUT}/${name} ($(ls -m "${HARNESS_OUT}/${name}"))"
}

run_job() {
  local name=$1 rc
  rm -rf "${HARNESS_OUT:?}/${name}"
  compose exec -T runner bash "${C_DIR}/lib/job.sh" "${name}" < /dev/null
  rc=$?
  if [[ ${rc} -ne 0 ]]; then
    failure_folder "${name}"
    rc=1
  fi
  return "${rc}"
}

stopped() {
  local name
  trap - INT TERM
  echo "run.sh: stopped by SIG$1" >&2
  for name in ${RUNNING:-}; do
    failure_folder "${name}" "the run was stopped by SIG$1 (in CI: the step timeout or a cancel) while this job ran"
  done
  exit "$2"
}

main() {
  local list_only=NO selection
  if [[ "${1:-}" == "--list" ]]; then
    list_only=YES
    shift
  fi
  case "${1:-}" in
    -h|--help) usage; return 0 ;;
    "") usage >&2; return 2 ;;
    -*) [[ "$1" == "--all" ]] || { echo "run.sh: unknown option $1" >&2; usage >&2; return 2; } ;;
  esac
  if [[ $# -ne 1 ]]; then
    echo "run.sh: give one selection; join several jobs with commas" >&2
    return 2
  fi
  selection="$(select_jobs "$1")" || return 2
  if [[ ${list_only} == "YES" ]]; then
    echo "${selection}"
    return 0
  fi

  check_dbflow || return 1
  IMAGE_PREFIX=${IMAGE_PREFIX:-ghcr.io/maikmichel/dbflow-test-}
  HARNESS_PROJECT=${HARNESS_PROJECT:-dbflux-c}
  HARNESS_OUT=${HARNESS_OUT:-${C_DIR}/out}
  mkdir -p "${HARNESS_OUT}"
  HARNESS_OUT="$(cd "${HARNESS_OUT}" && pwd)"
  HOST_UID="$(id -u)"
  HOST_GID="$(id -g)"
  export IMAGE_PREFIX HARNESS_OUT HOST_UID HOST_GID

  find_compose || return 1
  trap stop_stack EXIT
  trap 'stopped INT 130' INT
  trap 'stopped TERM 143' TERM
  RUNNING=${selection}
  local name
  # shellcheck disable=SC2086 # selection is a list of job names
  if ! start_stack ${selection}; then
    for name in ${selection}; do
      rm -rf "${HARNESS_OUT:?}/${name}"
      failure_folder "${name}" "the stack did not start, the job did not run"
    done
    RUNNING=""
    return 1
  fi

  local results="" failed=0
  for name in ${selection}; do
    log "Job ${name}"
    RUNNING=${name}
    if run_job "${name}"; then
      results="${results}PASS ${name}\n"
    else
      results="${results}FAIL ${name}\n"
      failed=1
    fi
    RUNNING=""
  done

  echo
  log "Summary"
  printf "%b" "${results}"
  return "${failed}"
}

main "$@"
