# Projects

dbFlux works in a folder that is a project. Two things describe it: where the configuration is stored, and how many schemas it has.

## dbFlux and dbFlow projects

| | dbFlux project | dbFlow project |
|---|---|---|
| Use it if | you develop with dbFlux only | you also deploy with [dbFlow](https://github.com/MaikMichel/dbFlow) |
| Configuration | in VS Code, for you only | in `build.env` and `apply.env` |
| Passwords | in the secret storage of VS Code | in `apply.env`, which Git ignores |
| Recognized by | the configuration you saved for this folder | `build.env` in the project folder |

How to set them up: [dbFlux project](../guides/dbflux-project.md), [dbFlow project](../guides/dbflow-project.md).

The status bar shows **dbFlux** or **dbFlow**. Click it to open the configuration: the panel in a dbFlux project, the two files in a dbFlow project. If a folder has both, it is a dbFlow project.

## Project modes

| Mode | Schemas | `apex`, `static`, `plugin` | `rest` |
|---|---|---|---|
| `SingleSchema` | one | `apex/f100` | `rest/modules` |
| `MultiSchema` | three: data, logic and app | `apex/f100` | `rest/modules` |
| `FlexSchema` | any number, one for each folder in `db` | `apex/<schema>/<workspace>/f100` | `rest/<schema>/modules` |

In `MultiSchema`, the tables are in the data schema, the business logic is in the logic schema, and everything for the APEX application is in the app schema. If you leave the names empty, dbFlux uses the project name with `_data`, `_logic` and `_app`.

In `build.env`, the modes are called `SINGLE`, `MULTI` and `FLEX`. A project with a REST connection is always `SingleSchema`.

[**dbFlux: Enable FlexMode**](../guides/flex.md#change-an-existing-project-to-flexschema) turns a `SingleSchema` or `MultiSchema` project into a `FlexSchema` project. There is no way back.

## Which user connects

With SQL*Net, the folder of a file decides:

| File | Mode | Connects as |
|---|---|---|
| `db/_setup/...` | all | the admin user |
| all others | `SingleSchema` | the app user, whatever the schema folder is called |
| `apex`, `static`, `plugin`, `rest` | `MultiSchema` | the app schema, like a file in its `db` folder |
| `apex`, `static`, `plugin`, `rest` | `FlexSchema` | the schema in the path, like a file in its `db` folder |
| `db/hr/...` | `MultiSchema`, `FlexSchema` | the app user as proxy: `app_user[hr]` |
| `db/hr/...` | the same, with a password for `hr` from **dbFlux: Set Schema Password** | `hr` |
| `db/hr/...` | the same, if `hr` is the app user | `hr` |

A leading number in the folder name doesn't count: files in `db/010_hr` run as `hr`.

[Over REST](../guides/rest-connection.md), all files run in the schema rest_compile is installed in. Files in `db/_setup` can't be compiled.

## Project mode detection

If no mode is saved, dbFlux finds it out from the schema folders in `db`:

| Schema folders | Detected mode |
|---|---|
| one, named like the app schema | `SingleSchema` |
| three, named like the data, logic and app schemas | `MultiSchema` |
| none | by the configured schemas: three different ones `MultiSchema`, two `FlexSchema`, otherwise `SingleSchema` |
| anything else | `FlexSchema` |

- A leading number (`010_data`) is ignored.
- dbFlux doesn't save the detected mode. The configuration panel shows a hint until you save it.
- In a folder without a configuration, the dbFlux panel suggests `SingleSchema` if there is exactly one schema folder.
