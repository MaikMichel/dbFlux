set define off
set verify off


prompt
prompt
prompt **********************************************************************
prompt ***  SCHEMA CREATION: dbflux_probe
prompt **********************************************************************
prompt
prompt


prompt dbflux_probe droppen
declare
  v_check number(1) := 0;
begin
  select 1
    into v_check
    from all_users
   where username = upper('dbflux_probe');
  dbms_output.put_line('drop user dbflux_probe cascade');
  execute immediate 'drop user dbflux_probe cascade';
exception
  when no_data_found then
    null; -- ok, nothing to drop  ´
end;
/

prompt create user dbflux_probe default tablespace users
create user dbflux_probe identified by "Pr0be&<^'1"
  default tablespace users
  temporary tablespace temp
  profile default
  account unlock;


-- 2 tablespace quotas for dbflux_probe
alter user dbflux_probe quota unlimited on users;

-- 2 roles for dbflux_probe
alter user dbflux_probe default role all;

-- 11 system privileges for dbflux_probe
grant create any context to dbflux_probe;
grant create any directory to dbflux_probe;
grant create any procedure to dbflux_probe;
grant create job to dbflux_probe;
grant create procedure to dbflux_probe;
grant create sequence to dbflux_probe;
grant create synonym to dbflux_probe;
grant create public synonym to dbflux_probe;
grant create table to dbflux_probe;
grant create trigger to dbflux_probe;
grant create type to dbflux_probe;
grant create view to dbflux_probe;
grant create session to dbflux_probe;

-- 5 object privileges for dbflux_probe
grant execute on sys.dbms_crypto to dbflux_probe;
grant execute on sys.utl_file to dbflux_probe;
grant execute on sys.utl_http to dbflux_probe;
grant execute on sys.dbms_rls to dbflux_probe;

grant create any context to dbflux_probe;

prompt **********************************************************************
prompt
prompt