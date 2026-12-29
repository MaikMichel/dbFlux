create or replace package body test_task_api is

  procedure add_task_opens_task is
    l_before number := task_api.open_tasks;
  begin
    task_api.add_task('Write a test');

    ut.expect(task_api.open_tasks).to_equal(l_before + 1);
  end add_task_opens_task;

  procedure complete_task_closes_task is
    l_before number := task_api.open_tasks;
    l_id     tasks.id%type;
  begin
    select min(id)
      into l_id
      from tasks
     where done = 'N';

    task_api.complete_task(l_id);

    ut.expect(task_api.open_tasks).to_equal(l_before - 1);
  end complete_task_closes_task;

end test_task_api;
/
