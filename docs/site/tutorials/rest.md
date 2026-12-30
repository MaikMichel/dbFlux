# A project over REST

You connect dbFlux to a schema through ORDS instead of SQL\*Net, compile a package that way, and see the result in APEX. This is how you work with a database that only offers `https`, like a workspace on oracleapex.com.

## Before you start

- Everything from [Your first project](first-project.md#before-you-start). You don't need to have done that tutorial.
- `curl`, `jq`, `zip` and `unzip` on your `PATH`: see [Install dbFlux](../install.md)

## 1. Start the database

If the database of another tutorial is still running, use it. Otherwise:

1. Download [compose.yml](compose.yml) into an empty folder.
2. Open a terminal in that folder and start the database:

    ```bash
    docker compose up -d --wait
    ```

!!! success "You should see"

    The command ends without an error, and both containers are reported as `Healthy`.

## 2. Create the schema

Over REST you can't create a database user, somebody has to give you a schema. Here you do that yourself, for the last time over SQL\*Net.

!!! warning

    `install.sql` drops the user `todo` and creates it again. What you made in another tutorial is gone from the database; your files stay.

1. Download [todo-rest.zip](todo-rest.zip) and unzip it into a new place, not over the folder of another tutorial.
2. Open the folder `todo` from the ZIP in VS Code (**File > Open Folder**).
3. Open a terminal in VS Code (**Terminal > New Terminal**) and run:

    ```bash
    sqlplus sys/dbFlow_Sys_23@localhost:1521/FREEPDB1 as sysdba @db/_setup/install.sql
    ```

4. Enter `exit` to leave SQL\*Plus.

!!! success "You should see"

    `Package body created.` at the end. The schema `todo` has the table `tasks` and the package `task_api`, and there is an APEX workspace `todo`.

## 3. Install rest_compile

dbFlux talks to a package in your schema: rest_compile. You install it in APEX, so this step needs no SQL\*Net.

1. Open the Command Palette (++ctrl+shift+p++, on macOS ++cmd+shift+p++) and run **dbFlux: Show REST Compile Installation Guide**. Click **Save install.sql** and save the file outside the project, for example in your downloads.
2. Open <http://localhost:8080/ords/apex> in your browser and sign in with the workspace `todo`, the user `wsadmin` and the password `wsadmin`. The first time, APEX asks you for a new password. If you have signed in before, use your own.
3. Open **SQL Workshop > SQL Commands**, enter this and click **Run**. It makes the schema available over REST:

    ```sql
    begin
      ords.enable_schema;
      commit;
    end;
    ```

4. Open **SQL Workshop > SQL Scripts**, click **Upload** and choose `install.sql`.
5. Click **Run** in the row of the script, and **Run** again at the end of the next page. That page lists lines SQL Workshop ignores, and that's fine.

    ![The results of install.sql in SQL Workshop: Status Complete](../images/rest/installed.png)

6. When the status is `Complete`, choose **Detail** and click **Go**. Then uncheck **Statement**, click **Go** again and scroll to the end.

!!! success "You should see"

    The values for your project. Keep the page open: `REST_CLIENT_TOKEN` is only printed this once.

    ![The end of the output, with REST_SQL_URL, REST_OAUTH_TOKEN_URL, REST_OAUTH_BASIC_B64 and REST_CLIENT_TOKEN](../images/rest/values.png)

## 4. Create the project

1. Go back to VS Code and run **dbFlux: Initialize Project structure (dbFlux)**.
2. Set **Connection Mode** to `REST` first, then fill in the fields. Copy the values without the quotes:

    ![The dbFlux configuration panel with the REST values, and the result of the connection test](../images/rest/panel.png)

    | Field | Value |
    |---|---|
    | Project Name | `todo` |
    | REST SQL URL | `http://localhost:8080/ords/todo/dbflow/deploy` |
    | Use OAuth | checked |
    | OAuth Token URL | `http://localhost:8080/ords/todo/oauth/token` |
    | Workspace | `todo` |
    | App Schema | `todo` |
    | OAuth Basic B64 | your `REST_OAUTH_BASIC_B64` |
    | Client Token | your `REST_CLIENT_TOKEN` |
    | Allow http:// | checked |

    dbFlux only accepts `https://`, because the values you just copied open your schema to everybody who has them. **Allow http://** is fine here: the database runs on your own computer.

3. Click **Test Connection**.
4. When it says `REST API reachable`, click **Save Configuration**, then **Reload Window** in the message.

!!! success "You should see"

    **dbFlux** in the status bar.

## 5. Add a procedure

From here on, nothing is different from a project over SQL\*Net.

1. Open `db/todo/sources/packages/task_api.pks` and add the procedure before the last `end`:

    ```sql
      procedure add_task(p_title in tasks.title%type);
    ```

2. Press ++ctrl+alt+b++ (**dbFlux: Compile current File**).

    ![The terminal: task_api.pks is compiled over REST](../images/rest/compiled.png)

3. Press ++ctrl+alt+o++ to switch to the body, and add the procedure before the last `end`. It contains a mistake on purpose:

    ```sql
      procedure add_task(p_title in tasks.title%type) is
      begin
        insert into tasks (name) values (trim(p_title));
      end add_task;
    ```

4. Press ++ctrl+alt+b++. The **Problems** panel shows the error, like over SQL\*Net. Click it to jump to the line.

    ![The Problems panel with ORA-00904, and the marked line in the editor](../images/rest/error.png)

5. The column is called `title`. Change `name` to `title` and press ++ctrl+alt+b++.

!!! success "You should see"

    `Successful` in the terminal, and the Problems panel is empty.

## 6. Look at the result

1. Open **SQL Workshop > SQL Commands** in the browser and run your procedure:

    ```sql
    begin
      task_api.add_task('Compile over REST');
      commit;
    end;
    ```

2. Replace it with this query and run it:

    ```sql
    select * from tasks
    ```

!!! success "You should see"

    Your task.

    ![SQL Commands with the query and the new task](../images/rest/result.png)

## Use oracleapex.com instead

You can do this tutorial in a free workspace on [oracleapex.com](https://oracleapex.com), without Docker and SQL\*Plus:

- Skip step 1, and in step 2 only unzip the project and open it.
- In step 3, sign in to your own workspace. If `select pattern from user_ords_schemas` shows a row in SQL Commands, the schema is available over REST already: leave out `ords.enable_schema`.
- In step 4, enter your own workspace and schema, and the URLs the script printed. They start with `https://`, so leave **Allow http://** unchecked.
- Before step 5, open `db/todo/tables/tasks.sql` and press ++ctrl+alt+b++ to create the table.

## What you have now

A project that needs nothing but `https` to compile, upload and export.

**Next**

- Guide: [Connect over REST](../guides/rest-connection.md), with what doesn't work over REST
- [All tutorials](index.md)

To stop the database, run `docker compose stop` in the folder with `compose.yml`. `docker compose down` deletes it.
