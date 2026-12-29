# Work with many schemas

In a `FlexSchema` project, the folders decide which schemas and workspaces there are:

```text
db/hr/...
apex/hr/hr_ws/f100
static/hr/hr_ws/f100
rest/hr/modules
```

One app user connects to all schemas as a proxy.

## Add a schema

1. Run **dbFlux: Add Schema**.
2. Check the main folders the schema needs: `apex`, `db`, `rest`, `static`.
3. Enter the name of the schema.
4. Click **Open Script** in the message and press ++ctrl+alt+b++ to create the user in the database.

!!! warning
    The script drops an existing user with the same name. If the schema exists already, don't run it. Allow the proxy connection instead:

    ```sql
    alter user hr grant connect through app_user;
    ```

If the database doesn't allow proxy connections, [save the password of the schema](passwords.md#give-a-schema-its-own-password).

## Add a workspace

1. Run **dbFlux: Add Workspace**.
2. Choose the schema. The list has the folders in `apex`.
3. Enter the name of the workspace.
4. Click **Open Script** in the message. Two scripts open: run `create_00_workspace.sql` first, then `create_01_user_wsadmin.sql`, which creates the APEX user `wsadmin`.

After that, you can [add applications](apex-applications.md) to the workspace.

## Run all setup scripts

`db/_setup/install.sql` runs the scripts of all schemas and workspaces. If the file exists, both commands add their scripts to it.

## Change an existing project to FlexSchema

Run **dbFlux: Enable FlexMode**. dbFlux moves your files, here with the app schema `hr` and the workspace `hr_ws`:

| Before | After |
|---|---|
| `apex/f100` | `apex/hr/hr_ws/f100` |
| `static/f100` | `static/hr/hr_ws/f100` |
| `rest/modules` | `rest/hr/modules` |

- There is no way back, so commit your files first.
- Folders in `plugin` are not moved. Move them to `plugin/hr/hr_ws` yourself.
- From a `SingleSchema` project, check the app user: it now connects as a proxy to every schema that has another name.
- The command is not available over REST.
