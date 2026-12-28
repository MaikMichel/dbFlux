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

end task_api;
/
