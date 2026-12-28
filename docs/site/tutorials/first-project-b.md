# Your first project

Set up a todo project, compile a table and a package, and fix a compile error. About 20 minutes, plus the database download.

**You need:** VS Code with dbFlux and the [PL/SQL extension](https://marketplace.visualstudio.com/items?itemName=xyz.plsql-language), `sqlplus` on your `PATH`, Docker (6 GB of memory, 25 GB of disk). On Windows also Git Bash.

## Start the database

Download [compose.yml](compose.yml) into an empty folder and run there:

```bash
docker compose up -d --wait
```

## Create the project

Open an empty folder `todo` in VS Code. In the Command Palette, run **dbFlux: Initialize Project structure (dbFlux)** and enter:

| Field | Value |
|---|---|
| Connection Mode | `SQLNET` |
| Project Name | `todo` |
| DB Connection | `localhost:1521/FREEPDB1` |
| App User | `todo` |
| App Password | `todo_Pwd_26` |
| Admin User | `sys` |
| Project Mode | `SingleSchema` |
| APEX Workspace | `todo` |
| App Schema | `todo` |

Click **Save Configuration**, then **Create folders and setup scripts**, then **Reload Window**.

![The Explorer with the folders of the todo project, and the messages of dbFlux](../images/first-project/folders.png)

`db/todo` is your schema folder. dbFlux compiles every file below it as the user `todo`.

## Create the database user

Open `db/_setup/install.sql` and press ++ctrl+alt+b++ (**dbFlux: Compile current File**). The password of `sys` is `dbFlow_Sys_23`. The terminal ends with:

```text
Successful
```

The script drops an existing user `todo`, so run it only once.

## Create a table

Press ++ctrl+alt+c++ (**dbFlux: Create Object**), choose `db/todo/tables` and enter `tasks`. Replace the template in `tasks.sql`, then press ++ctrl+alt+b++:

```sql
create table tasks (
  id     number generated always as identity primary key,
  title  varchar2(200 char) not null,
  done   varchar2(1 char) default 'N' not null
);
```

```text
Table created.
```

If dbFlux asks for a password, it is `todo_Pwd_26`.

## Create a package

Press ++ctrl+alt+c++, choose `db/todo/sources/packages` and enter `task_api`. Compile the specification first:

```sql
create or replace package task_api is

  function open_tasks return number;

end task_api;
/
```

++ctrl+alt+o++ switches to the body. Compile this one too, mistake included:

```sql
create or replace package body task_api is

  function open_tasks return number is
    l_count number;
  begin
    select count(*)
      into l_count
      from tasks
     where finished = 'N';

    return l_count;
  end open_tasks;

end task_api;
/
```

![The Problems panel with ORA-00904, and the marked line in the editor](../images/first-project/error.png)

Click the second error to jump to its line, change `finished` to `done`, and compile again:

```text
Package body created.
```

## Next

- The same project over REST *(not written yet)*
- [Compile files and schemas](../guides/compile.md)
