set define '^'
set verify off

-------------------------------------------------------------------------------------

PROMPT  =============================================================================
PROMPT  ==   CREATE WORKSPACE dbflux_probe
PROMPT  =============================================================================
PROMPT

declare
  v_workspace_id number;
begin
  select to_char(workspace_id)
    into v_workspace_id
    from apex_workspaces
   where workspace = upper('dbflux_probe');

  dbms_output.put_line('Workspace dbflux_probe allready installed!');
exception
  when no_data_found then
  -- workspace does not exist, so add it
    apex_instance_admin.add_workspace (p_workspace => 'dbflux_probe',
                                       p_primary_schema => upper('dbflux_probe_app'));

    commit;
end;
/