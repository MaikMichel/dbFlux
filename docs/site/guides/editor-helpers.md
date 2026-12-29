# Move and write faster

## Switch between specification and body

Press ++ctrl+alt+o++. This works for packages, types, and for a table and its newest [`tables_ddl` file](tables.md#change-an-existing-table).

## Copy a name with its package

Select the name of a procedure in a package and press ++ctrl+alt+a++. The clipboard then holds `task_api.open_tasks`, ready to paste into a call. In a table file, you get `tasks.title` for a selected column.

## Go to a folder

Press ++ctrl+alt+g++ and type a few letters of the path: `todopack` finds `db/todo/sources/packages`. dbFlux shows the folder in the Explorer.

## Log a variable

Select a variable, press ++ctrl+alt+w++, then a second key:

| Second key | Puts the log line |
|---|---|
| ++ctrl+alt+w++ | in place of the selection |
| ++ctrl+alt+down++ | below the current line |
| ++ctrl+alt+up++ | above the current line |

For `l_count` in a package, dbFlux writes:

```sql
logger.log('l_count: ' || l_count, l_scope);
```

There are templates for PL/SQL, JavaScript, TypeScript and shell scripts. To use your own logger, change the one of your language. `$VAR` is the selected text, and `$LBL` is the same text as a label:

```json
"dbFlux.languageBasedLogWrappers": {
  "plsql": "apex_debug.info('$LBL: %s', $VAR);"
}
```

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.languageBasedLogWrappers` | one template per language | the line that logs the selection |
