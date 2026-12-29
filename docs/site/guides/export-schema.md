# Export a schema

Export objects that so far exist only in the database, for example to start a project from an existing schema.

## Export a whole schema

1. Run **dbFlux: Export DB Schema into Folder** and choose the schema.
2. Enter the name of the folder below `db/`. The default is the folder of the schema.

!!! warning

    Existing files in the folder are overwritten. Commit your changes first, or export into a new folder and compare.

dbFlux creates one file per object, in the folders it also uses for new objects: tables, constraints, indexes, sequences, views, materialized views, packages, types, procedures, functions, triggers, jobs, synonyms, policies and contexts. utPLSQL packages go to `tests/packages`, grants to `ddl/base/010_grants.sql`.

## Export one object

Open the file of the object, run **dbFlux: Export DB Object (current)** and confirm the schema. The file is overwritten with the definition from the database. For a table, dbFlux also exports its constraints and indexes, and adds a [`-- File:` line](tables.md#split-a-table-file) for each of them.

The object doesn't have a file yet? Create an empty one with its name in the right folder first.

## Keep grants with their object

By default, all grants are in one file. With this setting, the grants of views and sources are in the file of the object:

```json
"dbFlux.exportSchema.grantsOfViewsAndSourcesAtObject": true
```

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.exportSchema.grantsOfViewsAndSourcesAtObject` | `false` | writes the grants of views and sources into their files |
