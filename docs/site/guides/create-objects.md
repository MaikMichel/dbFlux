# Create database objects

## Create an object

Press ++ctrl+alt+c++ or run **dbFlux: Create Object**. Choose the folder, then enter the name without an extension. A few letters are enough to find the folder: `todopack` finds `db/todo/sources/packages`.

![The list of folders, filtered to the tables folder](../images/first-project/create-object.png)

| Folder | Files |
|---|---|
| `sources/packages`, `tests/packages` | `<name>.pks` and `<name>.pkb` |
| `sources/types` | `<name>.tps` and `<name>.tpb` |
| all others below `db/` | `<name>.sql` |

The new files open filled with a snippet for their object type. Folders that don't exist yet are in the list too, and are created when you choose them.

!!! warning "Use a new name"

    If you enter the name of an object that already exists, dbFlux empties its files without asking.

## Change what new files contain

Each object type can have its own snippet, which dbFlux uses for every new, empty file in that folder.

1. Open a file that looks like the ones you want to create, and select the text. Without a selection you start with the snippet dbFlux ships.
2. Run **dbFlux: Create ObjectType Snippet** and choose the object type.
3. dbFlux saves the snippet in `.vscode/dbflux.code-snippets`. Edit it there.

```json
"views.sql": {
  "body": [
    "create or replace view ${TM_FILENAME_BASE} as",
    "select *",
    "  from ${1:table}",
    "/"
  ]
}
```

The name of the snippet is the folder and the extension, for example `sources-packages.pkb`. `${TM_FILENAME_BASE}` is the file name without its extension, and `${1:table}` is a place to fill in. Commit the file, and the whole team gets the same snippets.
