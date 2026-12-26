set serveroutput on
declare
  v_application_id apex_applications.application_id%type;
  v_workspace_id   apex_applications.workspace_id%type;

  v_b64            clob;

  gc_red           varchar2(7) := chr(27) || '[31m';
  gc_green         varchar2(7) := chr(27) || '[32m';
  gc_reset         varchar2(7) := chr(27) || '[0m';

  -- a REST server reuses its sessions: the schema of this one is restored at the end
  l_prev_schema    varchar2(128 char) := sys_context('userenv', 'current_schema');

  procedure restore_schema is
  begin
    execute immediate 'alter session set current_schema=' || dbms_assert.enquote_name(l_prev_schema, false);
  end;

  function get_file_mime_type(p_file_name in varchar2) return varchar2 is
    l_mime_type varchar2(2000) := 'application/octet-stream';
  begin
    select mime_type
      into l_mime_type
      from xmltable (xmlnamespaces (default 'http://xmlns.oracle.com/xdb/xdbconfig.xsd'),
                                            '//mime-mappings/mime-mapping'
                                    passing xdb.dbms_xdb.cfg_get()
                      columns
                        extension varchar2(50) path 'extension',
                        mime_type varchar2(100) path 'mime-type')
      where lower(extension) = lower(substr(p_file_name, instr(p_file_name, '.', -1) + 1))
        and rownum = 1;
    return l_mime_type;
  exception
    when no_data_found then
      return l_mime_type;
  end;
begin
  -- determine target app and workspace
  select application_id, workspace_id
    into v_application_id, v_workspace_id
    from apex_applications
   where to_char(application_id) = '18001' or upper(alias) = upper('18001');

  apex_util.set_security_group_id (p_security_group_id => v_workspace_id);

  execute immediate 'alter session set current_schema=' || apex_application.g_flow_schema_owner;


  -----------------------------------------------------------------------------------
  -- now load css/demo.css
  dbms_lob.createtemporary(v_b64, true, dbms_lob.session);

  dbms_lob.append(v_b64, 'LmRlbW8tcmVnaW9uIHsKICBjb2xvcjogcmVkOwoKICBtYXJnaW46IDBweDsKfQo=');

  --

  wwv_flow_api.create_app_static_file (p_flow_id      => v_application_id,
                                       p_file_name    => 'css/demo.css',
                                       p_mime_type    => get_file_mime_type(p_file_name => 'css/demo.css'),
                                       p_file_charset => 'utf-8',
                                       p_file_content => apex_web_service.clobbase642blob(v_b64));
  dbms_lob.freetemporary(v_b64);
  dbms_output.put_line(gc_green||' ... File uploaded as: css/demo.css' || gc_reset);


  -----------------------------------------------------------------------------------
  -----------------------------------------------------------------------------------
  -- now load css/demo.min.css
  dbms_lob.createtemporary(v_b64, true, dbms_lob.session);

  dbms_lob.append(v_b64, 'LmRlbW8tcmVnaW9ue2NvbG9yOnJlZDttYXJnaW46MH0=');

  --

  wwv_flow_api.create_app_static_file (p_flow_id      => v_application_id,
                                       p_file_name    => 'css/demo.min.css',
                                       p_mime_type    => get_file_mime_type(p_file_name => 'css/demo.min.css'),
                                       p_file_charset => 'utf-8',
                                       p_file_content => apex_web_service.clobbase642blob(v_b64));
  dbms_lob.freetemporary(v_b64);
  dbms_output.put_line(gc_green||' ... File uploaded as: css/demo.min.css' || gc_reset);


  -----------------------------------------------------------------------------------

  commit;
  restore_schema;
exception
  when others then
    dbms_output.put_line(gc_red||sqlerrm || gc_reset);
    restore_schema;
    raise;
end;
/
