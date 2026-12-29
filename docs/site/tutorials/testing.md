# Tests and code coverage

You run the utPLSQL tests of a package, write a test that fails, fix the package, and look at which lines your tests never reach.

## Before you start

- Everything from [Your first project](first-project.md#before-you-start). You don't need to have done that tutorial.
- [utPLSQL](https://www.utplsql.org) is already installed in the tutorial database.

## 1. Start the database

If the database of another tutorial is still running, use it. Otherwise:

1. Download [compose.yml](compose.yml) into an empty folder.
2. Open a terminal in that folder and start the database:

    ```bash
    docker compose up -d --wait
    ```

!!! success "You should see"

    The command ends without an error, and both containers are reported as `Healthy`.

## 2. Create the project

1. Download [todo-testing.zip](todo-testing.zip) and unzip it into a new place, not over the folder of another tutorial.
2. Open the folder `todo` from the ZIP in VS Code (**File > Open Folder**).
3. Open the Command Palette (++ctrl+shift+p++, on macOS ++cmd+shift+p++) and run **dbFlux: Initialize Project structure (dbFlux)**.
4. Set **Project Mode** to `SingleSchema` first. dbFlux suggests `FlexSchema`, because the folder already has a schema folder it doesn't know yet.
5. Fill in the other fields:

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

6. Click **Save Configuration**, then **Reload Window** in the message.

!!! success "You should see"

    **dbFlux** in the status bar.

## 3. Install the application

!!! warning

    `install.sql` drops the user `todo` and creates it again. What you made in another tutorial is gone from the database; your files stay.

1. Open `db/_setup/install.sql`. Besides the table and the package, it creates the test package `test_task_api`.
2. Press ++ctrl+alt+b++ (**dbFlux: Compile current File**).
3. Enter the password of `sys`: `dbFlow_Sys_23`.

!!! success "You should see"

    `Successful` in the terminal.

## 4. Run the tests

1. Open `db/todo/tests/packages/test_task_api.pks`. The comments that start with `--%` make it a test suite: `--%suite` names the suite, `--%test` turns the procedure below it into a test.
2. Press ++ctrl+alt+t++ (**dbFlux: Execute utPLSQL test with current Package**). If dbFlux asks for a password, enter `todo_Pwd_26`.

!!! success "You should see"

    `2 tests, 0 failed` in the terminal, and the same report next to your file. Every run opens a new report, so close the old ones.

    ![The test package, the report next to it and the terminal: 2 tests, 0 failed](../images/testing/passed.png)

The tests add and complete tasks, but the table stays as it was: utPLSQL rolls back the changes after each test.

## 5. Write a test that fails

A task without a title makes no sense, so `add_task` should refuse it with an error of its own. Write the test first.

1. In `test_task_api.pks`, add the new test before the last `end`:

    ```sql
      --%test(An empty title is refused)
      --%throws(-20002)
      procedure add_empty_title;
    ```

    `--%throws` says which error the test expects.

2. Press ++ctrl+alt+b++ to compile the file.
3. Open `test_task_api.pkb`, add the procedure before the last `end`, and compile this file too:

    ```sql
      procedure add_empty_title is
      begin
        task_api.add_task('   ');
      end add_empty_title;
    ```

4. Press ++ctrl+alt+t++.

!!! success "You should see"

    `3 tests, 1 failed`. The table refuses the empty title with the general error `ORA-01400`, but the test expects `-20002`.

    ![The report: the new test failed](../images/testing/failed.png)

## 6. Fix the package

1. Open `db/todo/sources/packages/task_api.pkb` and add the check at the start of `add_task`, before the `insert`:

    ```sql
        if trim(p_title) is null then
          raise_application_error(-20002, 'A task needs a title');
        end if;
    ```

2. Press ++ctrl+alt+b++.
3. Go back to `test_task_api.pkb` and press ++ctrl+alt+t++. The command runs the test package in the editor, so a test file has to be open.

!!! success "You should see"

    `3 tests, 0 failed`.

    ![The report: all three tests passed](../images/testing/fixed.png)

## 7. Find the lines without a test

1. Stay in `test_task_api.pkb` and press ++ctrl+alt+shift+t++ (**dbFlux: Execute utPLSQL code coverage for current Package**).
2. Select `task_api.pkb`, the package you want to measure, and press ++enter++.

    ![The list of packages with task_api.pkb](../images/testing/choose-package.png)

3. In the report, click `package body todo.task_api`. If the terminal is in the way, hide it with ++ctrl+j++ (on macOS ++cmd+j++).

!!! success "You should see"

    The source of the package. Green lines ran during the tests, the red one didn't: no test completes a task that doesn't exist.

    ![The coverage report: the line that raises the error in complete_task is red](../images/testing/coverage.png)

The report loads its styles and scripts from the internet, so it needs a connection.

Now you know which test is missing. It looks like the one you wrote: `complete_task(-1)` has to throw `-20001`.

## What you have now

A test suite that runs with one key, a package that refuses empty titles, and a report that shows what is still untested. dbFlux keeps the last reports in `tests/results`.

**dbFlux: Execute utPLSQL tests** in the Command Palette runs all test packages of the schema, not only the one in the editor.

**Next**

- [All tutorials](index.md)
- Guide: [Compile files and schemas](../guides/compile.md)

To stop the database, run `docker compose stop` in the folder with `compose.yml`. `docker compose down` deletes it.
