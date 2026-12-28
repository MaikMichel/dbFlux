create or replace package body test_task_api is

  procedure add_task_opens_task is
    l_before number := task_api.open_tasks;
  begin
    task_api.add_task('Write a test');

    ut.expect(task_api.open_tasks).to_equal(l_before + 1);
  end add_task_opens_task;

  procedure complete_unknown_task is
  begin
    task_api.complete_task(-1);
  end complete_unknown_task;

end test_task_api;
/
