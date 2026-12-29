# Set up a dbFlux project

A dbFlux project keeps its configuration in VS Code. Choose it if you develop with dbFlux only. If you also deploy with dbFlow, [set up a dbFlow project](dbflow-project.md).

## Start a new project

1. Open an empty folder in VS Code and run **dbFlux: Initialize Project structure (dbFlux)**.
2. Fill in the panel and click **Save Configuration**.
3. Choose what dbFlux creates:

| Button | Creates | Use it if |
|---|---|---|
| **Create folders and setup scripts** | the folders, and scripts for the database users and the APEX workspace | the users don't exist yet |
| **Create folders** | the folders | users and workspace exist already |

The tutorial [Your first project](../tutorials/first-project.md) shows every step.

## Fill in the panel

| Field | Value |
|---|---|
| Connection Mode | `SQLNET`, or `REST` to [connect through ORDS](rest-connection.md) |
| Project Name | the name of the project, saved in lower case |
| DB Connection | the address of the database, for example `localhost:1521/FREEPDB1` |
| App User | `SingleSchema`: the schema itself. `MultiSchema`, `FlexSchema`: the proxy user |
| App Password | leave it empty if dbFlux should [ask for it](passwords.md) |
| Admin User | for files in `db/_setup`, for example `sys` |
| Project Mode | how many schemas the project has, see [Project modes](../reference/projects.md#project-modes) |
| APEX Workspace | the workspace of your applications |
| App Schema, Data Schema, Logic Schema | the names of the schemas, only the fields your project mode needs |

## Create the database users

`db/_setup/install.sql` runs all setup scripts. Open it and press ++ctrl+alt+b++. dbFlux runs it as the admin user.

!!! warning
    The scripts drop existing users with the same names, with everything in them.

- To get the scripts, fill in **App Password**: the new user needs one. The script with the password is added to `.gitignore`.
- The script for the workspace also creates the APEX user `wsadmin`. The first password is `wsadmin` too, and APEX asks for a new one at the first login.
- In a `FlexSchema` project, the scripts create only the proxy user. [Add Schema and Add Workspace](flex.md) write the others.

## Open a project from Git

The configuration is not in the project folder, so everybody who clones the project enters it once: run **dbFlux: Initialize Project structure (dbFlux)** and save. dbFlux leaves the existing folders as they are.

## Change the configuration

Click **dbFlux** in the status bar, or run **dbFlux: Configure Project structure (dbFlux)**. Changes apply when you save. An empty password field keeps the saved password.

## Remove the configuration

**dbFlux: Remove dbFlux configuration from workspace** deletes the configuration and the saved passwords from VS Code. Your files stay.
