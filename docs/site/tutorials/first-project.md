# Your first project

You create a small todo project, compile a table and a package into an Oracle database, and fix a compile error that dbFlux shows you.

## Before you start

- VS Code with the extensions **dbFlux** and [PL/SQL](https://marketplace.visualstudio.com/items?itemName=xyz.plsql-language)
- `sqlplus` on your `PATH`
- Docker with 6 GB of memory and about 25 GB of free disk space
- On Windows: [Git Bash](../install.md#on-windows)

## 1. Start the database

1. Download [compose.yml](compose.yml) into an empty folder.
2. Open a terminal in that folder and start the database:

    ```bash
    docker compose up -d --wait
    ```

The first start downloads about 4 GB. After that, the database is ready in under a minute.

!!! success "You should see"

    The command ends without an error, and both containers are reported as `Healthy`.

## 2. Create the project

1. Create an empty folder `todo` and open it in VS Code (**File > Open Folder**).
2. Open the Command Palette (++ctrl+shift+p++, on macOS ++cmd+shift+p++) and run **dbFlux: Initialize Project structure (dbFlux)**.
3. Fill in the panel:

    ![The dbFlux configuration panel with the values of the todo project](../images/first-project/panel.png)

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

4. Click **Save Configuration**.
5. dbFlux asks whether to create the folder structure. Click **Create folders and setup scripts**.

!!! success "You should see"

    The project folders in the Explorer. `db/todo` is the folder of your schema: every file below it is compiled as the user `todo`.

    ![The Explorer with the folders of the todo project, and the messages of dbFlux](../images/first-project/folders.png)

Now click **Reload Window** in the message. After the reload, **dbFlux** appears in the status bar.

## 3. Create the database user

The setup scripts create the user `todo` and an APEX workspace of the same name.

1. Open `db/_setup/install.sql`.
2. Press ++ctrl+alt+b++. This runs **dbFlux: Compile current File**, the command you will use most.
3. Enter the password of `sys`: `dbFlow_Sys_23`.

!!! warning
    `install.sql` drops an existing user `todo` with everything in it. Run it only once.

!!! success "You should see"

    **Successful** at the end of the terminal.

    ![The terminal after install.sql: Successful](../images/first-project/installed.png)

## 4. Create a table

1. Press ++ctrl+alt+c++ (**dbFlux: Create Object**), type `db/todo/tables` and press ++enter++.

    ![Create Object with db/todo/tables selected](../images/first-project/create-object.png)

2. Enter the name `tasks`. dbFlux creates `tasks.sql` and fills it with a template.
3. Replace the template with this table:

    ```sql
    create table tasks (
      id     number generated always as identity primary key,
      title  varchar2(200 char) not null,
      done   varchar2(1 char) default 'N' not null
    );
    ```

4. Press ++ctrl+alt+b++. If dbFlux asks for a password, enter `todo_Pwd_26`.

!!! success "You should see"

    `Table created.` in the terminal. The first line shows who was connected: `todo`, taken from the folder of the file.

    ![The terminal after compiling tasks.sql: Table created](../images/first-project/table.png)

## 5. Create a package

1. Press ++ctrl+alt+c++ again, choose `db/todo/sources/packages` and enter the name `task_api`. dbFlux creates two files: `task_api.pks` for the specification and `task_api.pkb` for the body.
2. Replace the content of `task_api.pks` and press ++ctrl+alt+b++:

    ```sql
    create or replace package task_api is

      function open_tasks return number;

    end task_api;
    /
    ```

3. Press ++ctrl+alt+o++ to switch to the body.
4. Replace the content of `task_api.pkb` and press ++ctrl+alt+b++. It contains a mistake on purpose:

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

!!! success "You should see"

    Two errors in the **Problems** panel. Click the second one: the cursor jumps to the line with the mistake.

    ![The Problems panel with ORA-00904, and the marked line in the editor](../images/first-project/error.png)

## 6. Fix the error

The table has no column `finished`; it is called `done`.

1. In line 9, change `finished` to `done`.
2. Press ++ctrl+alt+b++.

!!! success "You should see"

    `Package body created.`, and the Problems panel is empty.

    ![The terminal after the fix: Package body created](../images/first-project/fixed.png)

## What you have now

A project whose files are the source of your schema: edit a file, press ++ctrl+alt+b++, and it is in the database. dbFlux took the connection from the folder the file is in.

**Next**

- Tutorials: [A project over REST](rest.md), [An APEX application](apex.md), [Tests and code coverage](testing.md)
- Guide: [Compile files and schemas](../guides/compile.md)

To stop the database, run `docker compose stop` in the folder with `compose.yml`. `docker compose down` deletes it.
