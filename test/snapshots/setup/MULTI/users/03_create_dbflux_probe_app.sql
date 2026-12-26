set define off
set verify off


prompt
prompt
prompt **********************************************************************
prompt ***  SCHEMA CREATION: dbflux_probe_app
prompt **********************************************************************
prompt
prompt


prompt dbflux_probe_app droppen
declare
  v_check number(1) := 0;
begin
  select 1
    into v_check
    from all_users
   where username = upper('dbflux_probe_app');
  dbms_output.put_line('drop user dbflux_probe_app cascade');
  execute immediate 'drop user dbflux_probe_app cascade';
exception
  when no_data_found then
    null; -- ok, nothing to drop  ´
end;
/

prompt create user dbflux_probe_app default tablespace users
create user dbflux_probe_app NO AUTHENTICATION
  default tablespace users
  temporary tablespace temp
  profile default
  account unlock;


-- 2 tablespace quotas for dbflux_probe_app
alter user dbflux_probe_app quota unlimited on users;

-- 2 roles for dbflux_probe_app
alter user dbflux_probe_app default role all;

-- 11 system privileges for dbflux_probe_app
grant create any context to dbflux_probe_app;
grant create any directory to dbflux_probe_app;
grant create any procedure to dbflux_probe_app;
grant create job to dbflux_probe_app;
grant create procedure to dbflux_probe_app;
grant create sequence to dbflux_probe_app;
grant create synonym to dbflux_probe_app;
grant create public synonym to dbflux_probe_app;
grant create table to dbflux_probe_app;
grant create trigger to dbflux_probe_app;
grant create type to dbflux_probe_app;
grant create view to dbflux_probe_app;
grant create session to dbflux_probe_app;

-- 5 object privileges for dbflux_probe_app
grant execute on sys.dbms_crypto to dbflux_probe_app;
grant execute on sys.utl_file to dbflux_probe_app;
grant execute on sys.utl_http to dbflux_probe_app;
grant execute on sys.dbms_rls to dbflux_probe_app;

grant create any context to dbflux_probe_app;

alter user dbflux_probe_app
  grant connect through dbflux_probe_depl;

prompt
prompt
prompt **********************************************************************
