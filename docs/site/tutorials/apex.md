# An APEX application

You upload a JavaScript and a CSS file to an APEX application, export the application into your project, change a page in the exported files, and install it again.

## Before you start

- Everything from [Your first project](first-project.md#before-you-start). You don't need to have done that tutorial.
- SQLcl: `sql` on your `PATH`. dbFlux exports applications with it.

## 1. Start the database

If the database of the first tutorial is still running, use it. Otherwise:

1. Download [compose.yml](compose.yml) into an empty folder.
2. Open a terminal in that folder and start the database:

    ```bash
    docker compose up -d --wait
    ```

!!! success "You should see"

    The command ends without an error, and both containers are reported as `Healthy`.

## 2. Create the project

1. Download [todo-apex.zip](todo-apex.zip) and unzip it into a new place, not over the folder of the first tutorial.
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

    `install.sql` drops the user `todo` and creates it again. What you made in the first tutorial is gone from the database; your files stay.

1. Open `db/_setup/install.sql`. It creates the user, the workspace, the table, the package and application 100.
2. Press ++ctrl+alt+b++ (**dbFlux: Compile current File**).
3. Enter the password of `sys`: `dbFlow_Sys_23`.
4. When the terminal shows `Successful`, open <http://localhost:8080/ords/f?p=100:1> in your browser.

!!! success "You should see"

    A plain list of tasks. The page already refers to a JavaScript and a CSS file, but nobody has uploaded them yet.

    ![The todo application: three tasks in a plain list](../images/apex/app-before.png)

## 4. Upload JavaScript and CSS

The files of application 100 are in `static/f100/src`. dbFlux uploads such a file when you compile it.

1. Open `static/f100/src/js/todo.js` and press ++ctrl+alt+b++. If dbFlux asks for a password, enter `todo_Pwd_26`.

    ![The terminal: todo.js, todo.min.js and todo.js.map are uploaded](../images/apex/upload.png)

    dbFlux uploaded three files: yours, a minified version, and a source map. The last lines show how a page refers to them: `#APP_FILES#js/todo#MIN#.js`.

2. Open `static/f100/src/css/todo.css` and press ++ctrl+alt+b++.
3. Reload the page in the browser.

!!! success "You should see"

    The number of open tasks above the list, and the finished task struck out.

    ![The todo application: 2 of 3 tasks open, the first one struck out](../images/apex/app-after.png)

## 5. Change the JavaScript file

1. Go back to `todo.js`. In the last statement, change `' tasks open'` to `' tasks to do'`.
2. Press ++ctrl+alt+b++ and reload the page in the browser.

!!! success "You should see"

    `2 of 3 tasks to do` above the list.

## 6. Export the application

1. Press ++ctrl+alt+e++ (**dbFlux: Export APEX Application**) and choose `apex/f100`. The other entry, `apex/*`, exports every application that has a folder in `apex`.

    ![The list of applications: apex/* and apex/f100](../images/apex/choose-application.png)

2. Wait for `done exporting Application 100` in the terminal.

!!! success "You should see"

    The application in `apex/f100`, one file per page and component.

    ![The Explorer with the exported files, and page 1 in the editor](../images/apex/exported.png)

Usually you change an application in the APEX Builder and export it again. With the files under version control, you see exactly what changed.

## 7. Install it again

The way back works too. To see it without the Builder, change the exported page:

1. Open `apex/f100/application/pages/page_00001.sql`, change `p_plug_name=>'Tasks'` to `p_plug_name=>'My tasks'`, and save.
2. Open `apex/f100/install.sql` and press ++ctrl+alt+b++.
3. dbFlux asks for the target application. Press ++enter++ to keep `100`. This replaces the application in the workspace.
4. When the terminal shows `Successful`, reload the page in the browser.

!!! success "You should see"

    The new title. Your JavaScript and CSS files are still there, because the export contains them.

    ![The todo application with the title My tasks](../images/apex/app-reinstalled.png)

## What you have now

An application whose pages, JavaScript and CSS are files in your project. You can put them under version control and install them in another database.

**Next**

- Tutorial: [Tests and code coverage](testing.md)
- [All tutorials](index.md)
- Guide: [Compile files and schemas](../guides/compile.md)

To stop the database, run `docker compose stop` in the folder with `compose.yml`. `docker compose down` deletes it.
