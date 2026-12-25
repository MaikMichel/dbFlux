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
wwv_flow_imp_shared.create_app_static_file(
 p_id=>wwv_flow_imp.id(__APPID__001502)
,p_file_name=>'js/demo.js.map'
,p_mime_type=>'application/json'
,p_file_charset=>'utf-8'
,p_file_content=>utl_raw.cast_to_raw('{"file":"js/demo.js.map in the DB"}'||chr(10))
);
wwv_flow_imp.component_end;
end;
/
