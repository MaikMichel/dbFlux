create or replace package test_task_api is

  --%suite(Task API)

  --%test(A new task is open)
  procedure add_task_opens_task;

  --%test(A completed task is no longer open)
  procedure complete_task_closes_task;

end test_task_api;
/
