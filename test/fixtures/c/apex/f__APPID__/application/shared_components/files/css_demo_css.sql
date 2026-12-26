prompt --application/shared_components/files/css_demo_css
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
-- /* css/demo.css in the DB */
wwv_flow_imp.g_varchar2_table := wwv_flow_imp.empty_varchar2_table;
wwv_flow_imp.g_varchar2_table(1) := '2F2A206373732F64656D6F2E63737320696E20746865204442202A2F0A';
wwv_flow_imp_shared.create_app_static_file(
 p_id=>wwv_flow_imp.id(__APPID__001503)
,p_file_name=>'css/demo.css'
,p_mime_type=>'text/css'
,p_file_charset=>'utf-8'
,p_file_content=>wwv_flow_imp.varchar2_to_blob(wwv_flow_imp.g_varchar2_table)
);
wwv_flow_imp.component_end;
end;
/
