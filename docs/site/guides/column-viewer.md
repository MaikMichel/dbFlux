# See the columns of a table

The view **DbStruct** in the Explorer shows the columns of the tables you work with, so you can write a query without opening the table file. It reads the files of your project and needs no connection.

## Add a table

Open a table file, or select the name of a table in any file, and press ++ctrl+shift+t++. To choose from a list, run **dbFlux: Add Table to Column-Viewer**.

![The DbStruct view with the columns of the table tasks, next to a package body](../images/column-viewer/columns.png)

A filled circle marks a column that the file declares `not null`. The buttons of the view add a table, remove all tables and read the files again.

!!! note

    In a dbFlux project, ++ctrl+shift+t++ replaces **Reopen Closed Editor** of VS Code on Windows and Linux.

## Copy columns

Select one or more columns, right-click and choose the separator, for example **Copy using &#39;,&#39;**. If you copy a whole table, each column has the name of its table: `tasks.id, tasks.title`.

## Drag columns into the editor

Drag the selected columns into the editor, and hold ++shift++ when you drop them. They are separated by the text in this setting:

```json
"dbFlux.showTableDetails.DragSelectionWith": ", "
```

## Insert columns with a snippet

A column snippet writes a line of code for each column you drag.

1. Run **dbFlux: Add Column-Snippet** and enter a name.
2. dbFlux adds an example to `.vscode/dbflux.code-snippets`. Change its body:

```json
"assign": {
  "scope": "dbflux.column_context",
  "body": [
    "l_§{dbflux_table}.§{dbflux_column} := p_§{dbflux_column};"
  ]
}
```

When you drop columns into the editor, dbFlux now asks which snippet to use.

| Placeholder | Becomes |
|---|---|
| `§{dbflux_table}`, `§{DBFLUX_TABLE}` | the name of the table, in lower or upper case |
| `§{dbflux_column}`, `§{DBFLUX_COLUMN}` | the name of the column, in lower or upper case |

Select the columns and not the table itself: for a whole table, the table placeholder gets the wrong name.

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.showTableDetails.DragSelectionWith` | `, ` | the text between the columns you drag: a comma, a colon, or `;` or ` := ` with a line break |
