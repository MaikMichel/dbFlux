prompt --application/shared_components/plugins/dynamic_action/demo_plugin
begin
--   Manifest
--     PLUGIN: DEMO_PLUGIN
--   Manifest End
wwv_flow_imp.component_begin (
 p_version_yyyy_mm_dd=>'2024.11.30'
,p_release=>'24.2.1'
,p_default_workspace_id=>1000000000000001
,p_default_application_id=>__APPID__
,p_default_id_offset=>0
,p_default_owner=>'__APP__'
);
wwv_flow_imp_shared.create_plugin(
 p_id=>wwv_flow_imp.id(__APPID__001600)
,p_plugin_type=>'DYNAMIC ACTION'
,p_name=>'DEMO_PLUGIN'
,p_display_name=>'dbFlux Demo Plugin'
,p_category=>'MISC'
,p_plsql_code=>wwv_flow_string.join(wwv_flow_t_varchar2(
'function render (',
'  p_dynamic_action in apex_plugin.t_dynamic_action,',
'  p_plugin         in apex_plugin.t_plugin )',
'  return apex_plugin.t_dynamic_action_render_result is',
'  l_result apex_plugin.t_dynamic_action_render_result;',
'begin',
'  l_result.javascript_function := ''dbfluxDemoPlugin'';',
'  return l_result;',
'end render;'))
,p_api_version=>2
,p_render_function=>'render'
,p_substitute_attributes=>true
,p_subscribe_plugin_settings=>true
,p_version_identifier=>'1.0'
,p_files_version=>1
);
wwv_flow_imp_shared.create_plugin_file(
 p_id=>wwv_flow_imp.id(__APPID__001601)
,p_plugin_id=>wwv_flow_imp.id(__APPID__001600)
,p_file_name=>'js/demo_plugin.js'
,p_mime_type=>'text/javascript'
,p_file_charset=>'utf-8'
,p_file_content=>utl_raw.cast_to_raw('// js/demo_plugin.js in the DB'||chr(10))
);
wwv_flow_imp_shared.create_plugin_file(
 p_id=>wwv_flow_imp.id(__APPID__001602)
,p_plugin_id=>wwv_flow_imp.id(__APPID__001600)
,p_file_name=>'css/demo_plugin.css'
,p_mime_type=>'text/css'
,p_file_charset=>'utf-8'
,p_file_content=>utl_raw.cast_to_raw('/* css/demo_plugin.css in the DB */'||chr(10))
);
wwv_flow_imp.component_end;
end;
/
