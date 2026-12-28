create or replace package task_api is

  function open_tasks return number;

  procedure add_task(p_title in tasks.title%type);

  procedure complete_task(p_id in tasks.id%type);

end task_api;
/
