prompt --application/shared_components/files/js_demo_js_map
begin
--   Manifest
--     APP STATIC FILES: __APPID__
--   Manifest End
wwv_flow_imp.component_begin (
 p_version_yyyy_mm_dd=>'2024.11.30'
,p_release=>'24.2.1'
,p_default_workspace_id=>1000000000000001
,p_default_application_id=>__APPID__
,p_default_id_offset=>0
,p_default_owner=>'__APP__'
);
-- {"file":"js/demo.js.map in the DB"}
wwv_flow_imp.g_varchar2_table := wwv_flow_imp.empty_varchar2_table;
wwv_flow_imp.g_varchar2_table(1) := '7B2266696C65223A226A732F64656D6F2E6A732E6D617020696E20746865204442227D0A';
wwv_flow_imp_shared.create_app_static_file(
 p_id=>wwv_flow_imp.id(__APPID__001502)
,p_file_name=>'js/demo.js.map'
,p_mime_type=>'application/json'
,p_file_charset=>'utf-8'
,p_file_content=>wwv_flow_imp.varchar2_to_blob(wwv_flow_imp.g_varchar2_table)
);
wwv_flow_imp.component_end;
end;
/
