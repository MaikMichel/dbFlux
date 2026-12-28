@db/_setup/users/01_create_todo.sql
@db/_setup/workspaces/todo/create_00_workspace.sql
@db/_setup/workspaces/todo/create_01_user_wsadmin.sql

-- the objects of the earlier tutorials, created in the schema todo
alter session set current_schema = todo;
@db/todo/tables/tasks.sql
@db/_setup/tasks_data.sql
@db/todo/sources/packages/task_api.pks
@db/todo/sources/packages/task_api.pkb
@db/_setup/app/install_app.sql
@db/todo/tests/packages/test_task_api.pks
@db/todo/tests/packages/test_task_api.pkb
