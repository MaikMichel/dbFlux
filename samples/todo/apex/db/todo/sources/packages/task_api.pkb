create or replace package body task_api is

  function open_tasks return number is
    l_count number;
  begin
    select count(*)
      into l_count
      from tasks
     where done = 'N';

    return l_count;
  end open_tasks;

  procedure add_task(p_title in tasks.title%type) is
  begin
    insert into tasks (title) values (trim(p_title));
  end add_task;

  procedure complete_task(p_id in tasks.id%type) is
  begin
    update tasks
       set done = 'Y'
     where id = p_id;

    if sql%rowcount = 0 then
      raise_application_error(-20001, 'There is no task ' || p_id);
    end if;
  end complete_task;

end task_api;
/
