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
-- // js/demo_plugin.js in the DB
wwv_flow_imp.g_varchar2_table := wwv_flow_imp.empty_varchar2_table;
wwv_flow_imp.g_varchar2_table(1) := '2F2F206A732F64656D6F5F706C7567696E2E6A7320696E207468652044420A';
wwv_flow_imp_shared.create_plugin_file(
 p_id=>wwv_flow_imp.id(__APPID__001601)
,p_plugin_id=>wwv_flow_imp.id(__APPID__001600)
,p_file_name=>'js/demo_plugin.js'
,p_mime_type=>'text/javascript'
,p_file_charset=>'utf-8'
,p_file_content=>wwv_flow_imp.varchar2_to_blob(wwv_flow_imp.g_varchar2_table)
);
-- /* css/demo_plugin.css in the DB */
wwv_flow_imp.g_varchar2_table := wwv_flow_imp.empty_varchar2_table;
wwv_flow_imp.g_varchar2_table(1) := '2F2A206373732F64656D6F5F706C7567696E2E63737320696E20746865204442202A2F0A';
wwv_flow_imp_shared.create_plugin_file(
 p_id=>wwv_flow_imp.id(__APPID__001602)
,p_plugin_id=>wwv_flow_imp.id(__APPID__001600)
,p_file_name=>'css/demo_plugin.css'
,p_mime_type=>'text/css'
,p_file_charset=>'utf-8'
,p_file_content=>wwv_flow_imp.varchar2_to_blob(wwv_flow_imp.g_varchar2_table)
);
wwv_flow_imp.component_end;
end;
/
