set define off
set verify off


prompt
prompt
prompt **********************************************************************
prompt ***  SCHEMA CREATION: dbflux_probe_logic
prompt **********************************************************************
prompt
prompt


prompt dbflux_probe_logic droppen
declare
  v_check number(1) := 0;
begin
  select 1
    into v_check
    from all_users
   where username = upper('dbflux_probe_logic');
  dbms_output.put_line('drop user dbflux_probe_logic cascade');
  execute immediate 'drop user dbflux_probe_logic cascade';
exception
  when no_data_found then
    null; -- ok, nothing to drop  ´
end;
/

prompt create user dbflux_probe_logic default tablespace users
create user dbflux_probe_logic NO AUTHENTICATION
  default tablespace users
  temporary tablespace temp
  profile default
  account unlock;


-- 2 tablespace quotas for dbflux_probe_logic
alter user dbflux_probe_logic quota unlimited on users;

-- 2 roles for dbflux_probe_logic
alter user dbflux_probe_logic default role all;

-- 11 system privileges for dbflux_probe_logic
grant create any context to dbflux_probe_logic;
grant create any directory to dbflux_probe_logic;
grant create any procedure to dbflux_probe_logic;
grant create job to dbflux_probe_logic;
grant create procedure to dbflux_probe_logic;
grant create sequence to dbflux_probe_logic;
grant create synonym to dbflux_probe_logic;
grant create public synonym to dbflux_probe_logic;
grant create table to dbflux_probe_logic;
grant create trigger to dbflux_probe_logic;
grant create type to dbflux_probe_logic;
grant create view to dbflux_probe_logic;
grant create session to dbflux_probe_logic;

-- 5 object privileges for dbflux_probe_logic
grant execute on sys.dbms_crypto to dbflux_probe_logic;
grant execute on sys.utl_file to dbflux_probe_logic;
grant execute on sys.utl_http to dbflux_probe_logic;
grant execute on sys.dbms_rls to dbflux_probe_logic;

grant create any context to dbflux_probe_logic;

alter user dbflux_probe_logic
  grant connect through dbflux_probe_depl;

prompt
prompt
prompt **********************************************************************
