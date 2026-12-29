# Folders

dbFlux decides by the folder what to do with a file. **dbFlux: Initialize Project structure (dbFlux)** creates these folders for you.

## Project

| Folder | Content |
|---|---|
| `apex` | exported [APEX applications](../guides/apex-applications.md) |
| `db` | the database objects, one folder for each schema |
| `db/_setup` | scripts that run as the admin user, for example to create users and workspaces |
| `plugin` | the files of your [APEX plugins](../guides/plugins.md); created with the first plugin |
| `reports` | [report templates](../guides/reports.md) |
| `rest` | [REST modules](../guides/rest-modules.md), and in `access` their roles, privileges and mappings |
| `static` | [static application files](../guides/static-files.md) |
| `.hooks` | scripts that [dbFlow runs](../guides/triggers-and-hooks.md#add-a-hook-for-dbflow) before (`pre`) and after (`post`) a deployment; also in `db` and in each schema folder |

In a `FlexSchema` project, `apex`, `static`, `plugin` and `rest` have [more levels](projects.md#project-modes).

To use another name for `db`, change the setting `dbFlux.mapping.dbFolder` and run **Developer: Reload Window**. In a dbFlow project, keep `db`: dbFlow expects this name.

## Schema

Each folder in `db`, except `_setup`, is a schema and has the same structure:

| Folder | Content |
|---|---|
| `constraints/checks`, `foreigns`, `primaries`, `uniques` | constraints by type |
| `contexts` | application contexts |
| `ddl/init`, `ddl/patch/pre`, `ddl/patch/post` | DDL scripts for a deployment |
| `dml/base`, `dml/init`, `dml/patch/pre`, `dml/patch/post` | DML scripts for a deployment |
| `indexes/defaults`, `primaries`, `uniques` | indexes: not unique, for primary keys, unique |
| `jobs` | scheduler jobs |
| `mviews` | materialized views |
| `policies` | policies |
| `sequences` | sequences |
| `sources/functions`, `packages`, `procedures`, `triggers`, `types` | PL/SQL code |
| `synonyms/private`, `synonyms/public` | synonyms |
| `tables` | one `create table` script for each table |
| `tables/tables_ddl` | changes to existing tables, for example `employees.1.sql` |
| `tests/packages` | packages with [utPLSQL tests](../guides/tests.md) |
| `views` | views |

Packages and types have one file for the specification (`.pks`, `.tps`) and one for the body (`.pkb`, `.tpb`).

## Scripts for a deployment

dbFlux runs a script in `ddl` or `dml` only when you compile it. A dbFlow deployment chooses the scripts by folder:

| Folder | dbFlow runs it |
|---|---|
| `init` | only in the first installation |
| `patch/pre`, `patch/post` | only in an update, at the beginning or at the end |
| `base` | always, so the script has to work more than once |
