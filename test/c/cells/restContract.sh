#!/usr/bin/env bash
# Level C: the fixtures and rules of the fake rest_compile match the real answers (sourced by
# test/c/lib/job.sh). Every case of test/c/lib/rest_contract.sh is a step here; level B runs the
# same cases against the fake. No environment snapshot is replayed: the REST cells do that.
#
# The cases work on their own package (demo_contract_pkg) and their own app (APP_ID + 900: the
# overlay's app with a static file and a plugin added), which are dropped again at the end.

# contract_app_export <app id> : the overlay's app in one file, as impapp takes it, with the static
# file and the plugin the export cases ask for
contract_app_export() {
  local id=$1 app_dir="${OVERLAY_DIR}/apex/f__APPID__" line
  while IFS= read -r line; do
    if [[ "${line}" == *end_environment.sql ]]; then
      cat << SQL
prompt --application/dbflux_contract
begin
wwv_flow_imp.component_begin (
 p_version_yyyy_mm_dd=>'2024.11.30'
,p_release=>'24.2.1'
,p_default_workspace_id=>1000000000000001
,p_default_application_id=>__APPID__
,p_default_id_offset=>0
,p_default_owner=>'__APP__'
);
wwv_flow_imp.g_varchar2_table := wwv_flow_imp.empty_varchar2_table;
wwv_flow_imp.g_varchar2_table(1) := '2F2A20636F6E7472616374202A2F';
wwv_flow_imp_shared.create_app_static_file(
 p_id=>wwv_flow_imp.id(__APPID__00901)
,p_file_name=>'css/demo.css'
,p_mime_type=>'text/css'
,p_file_charset=>'utf-8'
,p_file_content=>wwv_flow_imp.varchar2_to_blob(wwv_flow_imp.g_varchar2_table)
);
wwv_flow_imp_shared.create_plugin(
 p_id=>wwv_flow_imp.id(__APPID__00902)
,p_plugin_type=>'DYNAMIC ACTION'
,p_name=>'${CONTRACT_PLUGIN}'
,p_display_name=>'dbFlux contract'
,p_category=>'EXECUTE'
,p_api_version=>2
,p_render_function=>'render'
,p_substitute_attributes=>true
,p_subscribe_plugin_settings=>true
,p_version_identifier=>'1.0'
);
wwv_flow_imp_shared.create_plugin_file(
 p_id=>wwv_flow_imp.id(__APPID__00903)
,p_plugin_id=>wwv_flow_imp.id(__APPID__00902)
,p_file_name=>'js/demo.js'
,p_mime_type=>'text/javascript'
,p_file_charset=>'utf-8'
,p_file_content=>wwv_flow_imp.varchar2_to_blob(wwv_flow_imp.g_varchar2_table)
);
wwv_flow_imp.component_end;
end;
/
SQL
    fi
    if [[ "${line}" == @@* ]]; then
      cat "${app_dir}/${line#@@}" || return 1
    fi
  done < "${app_dir}/install.sql" \
    | sed "s/nvl(wwv_flow_application_install.get_application_alias,'[^']*')/'DBFLUX-CONTRACT'/" \
    | fixture_replace_tokens "$(upper "${JOB_DATA}")" "$(upper "${JOB_LOGIC}")" "$(upper "${JOB_APP}")" "$(upper "${JOB_WORKSPACE}")" "${id}"
}

# the app's export, and a schema without errors: compileschema reports every invalid object, and the
# overlay has one on purpose (its spec and body, or only the body: what an earlier cell compiled)
contract_prepare() {
  rm -rf "${CONTRACT_DIR}"
  mkdir -p "${CONTRACT_DIR}" || return 1
  contract_app_export "${CONTRACT_APP_ID}" > "${CONTRACT_APP_FILE}" || return 1
  query_as_app "select listagg(case object_type when 'PACKAGE' then 'pks' else 'pkb' end, ',') within group (order by object_type)
    from user_objects where object_name = 'DEMO_BROKEN_PKG'" > "${CONTRACT_DIR}/broken_files.txt" || return 1
  sql_as_app <<SQL
whenever sqlerror exit failure
drop package if exists demo_broken_pkg;
drop package body if exists demo_broken_pkg;
drop package if exists ${CONTRACT_PACKAGE};
exit
SQL
}

contract_cleanup() {
  local ext
  sql_as_app <<SQL || return 1
whenever sqlerror exit failure
drop package if exists ${CONTRACT_PACKAGE};
begin
  apex_util.set_workspace(upper('${JOB_WORKSPACE}'));
  for a in (select application_id from apex_applications where application_id = ${CONTRACT_APP_ID}) loop
    apex_application_install.remove_application(a.application_id);
  end loop;
  commit;
end;
/
exit
SQL
  for ext in $(tr ',' ' ' < "${CONTRACT_DIR}/broken_files.txt"); do
    echo "--- demo_broken_pkg.${ext} again"
    echo "@${PROJECT_DIR}/db/demo/sources/packages/demo_broken_pkg.${ext}" | sql_as_app || return 1
  done
}

cells_restContract() {
  local id log
  case "${JOB}" in
    rest-oauth|rest-token) ;;
    *) return 0 ;;
  esac
  if [[ ${BOOTSTRAP_OK} != "YES" ]]; then
    skip_after_failed_bootstrap restContract "the fake rest_compile's fixtures match the real answers"
    return 1
  fi

  CONTRACT_AUTH="${JOB_REST_AUTH}"
  CONTRACT_SQL_URL="$(rest_env REST_SQL_URL)"
  CONTRACT_TOKEN_URL="$(rest_ords_base)/$(rest_alias)/oauth/token"
  CONTRACT_CLIENT_TOKEN="$(rest_env REST_CLIENT_TOKEN)"
  CONTRACT_BASIC_B64="$(rest_env REST_OAUTH_BASIC_B64)"
  CONTRACT_APP_ID=$((JOB_APP_ID + 900))
  CONTRACT_DIR="${STEPS_DIR}/contract"
  CONTRACT_APP_FILE="${CONTRACT_DIR}/app.sql"
  # shellcheck source=test/c/lib/rest_contract.sh
  source "${C_DIR}/lib/rest_contract.sh"

  assert_step restContract.prepare "rest_compile contract: the app export and a schema without errors" ok \
    "${STEPS_DIR}/cell-restContract.prepare.log" contract_prepare || CELLS_RC=1
  for id in $(contract_cases "${CONTRACT_AUTH}"); do
    assert_step "restContract.${id}" "rest_compile contract: ${id} answers like the fake" ok \
      "${STEPS_DIR}/cell-restContract.${id}.log" contract_case "${id}" || CELLS_RC=1
  done
  log="${STEPS_DIR}/cell-restContract.fixtures.log"
  assert_step restContract.fixtures "rest_compile contract: every fixture is compared or named" ok \
    "${log}" contract_fixture_report "${CONTRACT_AUTH}" || CELLS_RC=1
  sed -n 's/^NOT COMPARED/       NOT COMPARED/p' "${log}"
  assert_step restContract.cleanup "rest_compile contract: drop its package and app" ok \
    "${STEPS_DIR}/cell-restContract.cleanup.log" contract_cleanup || CELLS_RC=1
}
