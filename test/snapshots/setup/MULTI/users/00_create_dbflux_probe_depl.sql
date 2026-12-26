set define off
set verify off

prompt
prompt
prompt **********************************************************************
prompt ***  USER CREATION: dbflux_probe_depl
prompt **********************************************************************
prompt
prompt

prompt dbflux_probe_depl droppen
declare
  v_check number(1) := 0;
begin
  select 1
    into v_check
    from all_users
   where username = upper('dbflux_probe_depl');
  dbms_output.put_line('drop user dbflux_probe_depl cascade');
  execute immediate 'drop user dbflux_probe_depl cascade';
exception
  when no_data_found then
    null; -- ok, nothing to drop  ´
end;
/

prompt create user dbflux_probe_depl default tablespace users
create user dbflux_probe_depl identified by "Pr0be&<^'1"
  default tablespace users
  temporary tablespace temp
  profile default
  account unlock;



-- 2 roles for dbflux_probe_depl
grant connect to dbflux_probe_depl;
alter user dbflux_probe_depl default role all;
grant create any context to dbflux_probe_depl;

prompt **********************************************************************
prompt
prompt