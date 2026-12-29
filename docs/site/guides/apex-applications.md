# Work with APEX applications

dbFlux exports an application into your project as one file per page and component, and installs it from there. To see it step by step, follow the tutorial [An APEX application](../tutorials/apex.md).

Over SQL*Net, exports need SQLcl: `sql` on your `PATH`.

## Add an application

Run **dbFlux: Add APEX Application** and enter the ID of an application that already exists in the workspace. dbFlux creates these folders:

| Folder | For |
|---|---|
| `apex/f<id>` | the exported application |
| `static/f<id>/src` | its [static files](static-files.md), with `js`, `css` and `img` |

In a FLEX project, you first choose the schema and the workspace. The folders are then `apex/<schema>/<workspace>/f<id>` and `static/<schema>/<workspace>/f<id>`.

## Export an application

Press ++ctrl+alt+e++ or run **dbFlux: Export APEX Application**, and choose the application. `apex/*` exports every application that has a folder in `apex`.

![The list of applications: apex/* and apex/f100](../images/apex/choose-application.png)

The export replaces the whole folder of the application. If it fails, the old files stay.

## Install an application

Open `apex/f<id>/install.sql` and press ++ctrl+alt+b++. dbFlux asks for the target application:

- Keep the ID to replace the application in the workspace.
- Enter another ID to install a copy next to it.

The workspace is the one from the project configuration, or in a FLEX project the one in the path.

## Change what is exported

dbFlux runs `apex export -applicationid <id> -split`. Add more options of SQLcl in the settings, for example to leave out the date, so that unchanged files stay unchanged in git:

```json
"dbFlux.exportApplications.AppendFollowingOptionString": "-skipExportDate"
```

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.exportApplications.AppendFollowingOptionString` | empty | options added to `apex export` |
