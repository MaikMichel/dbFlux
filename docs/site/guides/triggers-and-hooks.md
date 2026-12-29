# Run more files after a compile

A custom trigger runs another SQL file each time you compile a file that matches a pattern: for example, one that generates a table API when a table changes. Custom triggers need a SQL*Net connection.

## Run a file after a compile

Run **dbFlux: Add Custom Trigger Run**. dbFlux adds an example to `.vscode/settings.json` and opens the file. Change it to what you need:

```json
"dbFlux.customTriggerRuns": [
  {
    "triggeringExpression": "db/todo/tables/.+\\.sql",
    "runFile": "db/todo/.hooks/post/after_table.sql",
    "runFileParameters": ["${fileBasenameNoExtension}"]
  }
]
```

- `triggeringExpression` is a regular expression. dbFlux compares it with the full path of the compiled file, always with `/`.
- `runFile` is the path of the file to run, starting at the project folder. It runs as the user its folder belongs to.
- `runFileParameters` are passed to the file as `&1`, `&2` and so on. VS Code variables such as `${fileBasename}` are replaced.

```sql
prompt table &1 was compiled
```

The file also runs when the compiled object has PL/SQL errors, but not when the script itself stops with an error. When several patterns match, all of their files run. If one fails, the others still run, and the task ends as failed.

## Run the result of a function

A trigger call runs a function that returns a script as a `clob`. dbFlux writes the result into a file and runs that file:

```json
"dbFlux.customTriggerCalls": [
  {
    "triggeringExpression": "db/todo/tables/.+\\.sql",
    "runMethod": "table_api.get_script('${fileBasenameNoExtension}')",
    "runMethodTargetFile": "db/todo/sources/packages/generated_api.sql"
  }
]
```

The folder of `runMethodTargetFile` must exist. The function is called, and the file run, as the user this folder belongs to. Trigger calls run before trigger runs.

## Run only the triggers

Run **dbFlux: Run trigger for current File** to start the triggers of the open file without compiling it.

## Add a hook for dbFlow

Files in a `.hooks` folder run before (`pre`) or after (`post`) a [dbFlow](https://github.com/MaikMichel/dbFlow) deployment. dbFlux creates them for you, but does not run them when you compile.

Run **dbFlux: Add .hook file**, choose the folder and enter a name. The new file contains a template that shows the parameters dbFlow passes:

| Folder | When dbFlow runs the file | Parameters |
|---|---|---|
| `.hooks/pre`, `.hooks/post` | before and after the whole deployment | `VERSION`, `MODE` |
| `db/<schema>/.hooks/pre`, `db/<schema>/.hooks/post` | before and after the files of the schema | `VERSION`, `MODE`, `ALL_TABLES` |

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.customTriggerRuns` | none | the files to run after a compile |
| `dbFlux.customTriggerCalls` | none | the functions whose result is run after a compile |
