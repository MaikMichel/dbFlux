prompt --application/user_interfaces
begin
--   Manifest
--     USER INTERFACES: __APPID__
--   Manifest End
wwv_flow_imp.component_begin (
 p_version_yyyy_mm_dd=>'2024.11.30'
,p_release=>'24.2.1'
,p_default_workspace_id=>1000000000000001
,p_default_application_id=>__APPID__
,p_default_id_offset=>0
,p_default_owner=>'__APP__'
);
wwv_flow_imp_shared.create_user_interface(
 p_id=>wwv_flow_imp.id(__APPID__001000)
,p_theme_id=>42
,p_home_url=>'f?p=&APP_ID.:1:&APP_SESSION.::&DEBUG.:::'
,p_login_url=>'f?p=&APP_ID.:LOGIN:&APP_SESSION.::&DEBUG.:::'
,p_theme_style_by_user_pref=>false
,p_built_with_love=>false
,p_global_page_id=>0
,p_navigation_list_position=>'SIDE'
,p_nav_bar_type=>'LIST'
);
wwv_flow_imp.component_end;
end;
/
