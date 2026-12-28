# Compile files and schemas

## Compile the current file

Press ++ctrl+alt+b++ or run **dbFlux: Compile current File**. dbFlux saves the file and runs it as the user its folder belongs to:

| File | Runs as |
|---|---|
| `db/<schema>/...` | the user of that schema |
| `db/_setup/...` | the admin user |

Errors appear in the Problems panel. Click one to jump to its line.

![The Problems panel with ORA-00904, and the marked line in the editor](../images/first-project/error.png)

## Compile whole schemas

Press ++shift+alt+b++ or run **dbFlux: Compile selected Schemas**. Choose the schemas, then **Invalid** (only invalid objects) or **All**. With a single schema folder, dbFlux skips the first question.

## Show compiler warnings

Warnings are off by default. Turn them on in the settings:

```json
"dbFlux.showWarningMessages.AfterCompilation": true
```

## Use SQLcl instead of SQL*Plus

```json
"dbFlux.cliToUseForCompilation": "SQLcl"
```

SQL*Plus is faster, because it starts no Java VM.

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.cliToUseForCompilation` | `SQL*Plus` | the client that runs your files |
| `dbFlux.showWarningMessages.AfterCompilation` | `false` | shows PL/SQL warnings |
| `dbFlux.showWarningMessages.AfterCompilationExcludingFollowingCodes` | `5018`, `7203`, `6009`, `6010`, `7204`, `6023` | the warnings that stay hidden |
| `dbFlux.showWarningMessages.FocusProblemPanelWhenExists` | `true` | opens the Problems panel when there are errors |
