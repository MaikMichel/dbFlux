create or replace package test_task_api is

  --%suite(Task API)

  --%test(A new task is open)
  procedure add_task_opens_task;

  --%test(Completing an unknown task fails)
  --%throws(-20001)
  procedure complete_unknown_task;

end test_task_api;
/
