# Settings

Open the settings of VS Code and search for `dbFlux`, or add them to `settings.json`. In the settings of the workspace they apply only to that project.

## General

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.loggingMode` | `INFO` | how much the [output](../guides/troubleshooting.md#see-what-dbflux-does) shows: `DEBUG`, `INFO`, `WARN`, `ERROR` or `NONE`; after a reload of the window |
| `dbFlux.mapping.dbFolder` | `db` | the name of the [`db` folder](folders.md#project); after a reload of the window |

## Compile

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.cliToUseForCompilation` | `SQL*Plus` | the [client that runs your files](../guides/compile.md#use-sqlcl-instead-of-sqlplus): `SQL*Plus` or `SQLcl`; not used over REST |
| `dbFlux.extensionsWhichShouldBeHandeldBySqlCli` | `sql`, `pks`, `pkb`, `tps`, `tpb`, `prc`, `fnc` | the [files dbFlux can run](../guides/troubleshooting.md#current-filetype-or-location-is-not-supported) |
| `dbFlux.configCLI.UseSQLplusSPERRORLOGTable` | `false` | logs errors with `set errorlogging on`, which creates the table `SPERRORLOG` in your schemas and empties it before each compile; not used over REST |
| `dbFlux.showWarningMessages.AfterCompilation` | `false` | shows [PL/SQL warnings](../guides/compile.md#show-compiler-warnings) |
| `dbFlux.showWarningMessages.AfterCompilationExcludingFollowingCodes` | `5018`, `7203`, `6009`, `6010`, `7204`, `6023` | the warnings that stay hidden |
| `dbFlux.showWarningMessages.FocusProblemPanelWhenExists` | `true` | opens the Problems panel when there are errors |
| `dbFlux.showWarningMessages.showWarningsAndErrorsWithColoredOutput` | `true` | colors the output in the terminal |
| `dbFlux.customTriggerRuns` | | [files to run](../guides/triggers-and-hooks.md#run-a-file-after-a-compile) after a compile |
| `dbFlux.customTriggerCalls` | | [functions whose result is run](../guides/triggers-and-hooks.md#run-the-result-of-a-function) after a compile |

## Export and tests

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.exportSchema.grantsOfViewsAndSourcesAtObject` | `false` | writes the [grants of views and sources](../guides/export-schema.md#keep-grants-with-their-object) into their files |
| `dbFlux.exportApplications.AppendFollowingOptionString` | | [options added to `apex export`](../guides/apex-applications.md#change-what-is-exported) |
| `dbFlux.test.Output.Format` | `ANSI Console` | the [test report](../guides/tests.md#get-an-html-report): `ANSI Console` or `HTML Report` |

## JavaScript and CSS

These apply to [static application files](../guides/static-files.md#minified-files-and-source-maps) and plugin files.

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.javaScriptModification.createAndUploadJavascriptMinifiedVersion` | `true` | also uploads `<name>.min.js` |
| `dbFlux.javaScriptModification.createAndUploadJavascriptSourceMap` | `true` | also uploads `<name>.js.map`, only together with the minified version |
| `dbFlux.cssModification.createAndUploadCSSMinifiedVersion` | `true` | also uploads `<name>.min.css` |

## Editor

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.languageBasedLogWrappers` | one template per language | the [line that logs the selection](../guides/editor-helpers.md#log-a-variable) |
| `dbFlux.showTableDetails.DragSelectionWith` | `, ` | the text between the [columns you drag](../guides/column-viewer.md#drag-columns-into-the-editor) |

## REST connection

These apply to a [REST connection](../guides/rest-connection.md). All values are seconds.

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.restCompile.connectTimeout` | `10` | how long dbFlux waits for the connection |
| `dbFlux.restCompile.tokenMaxTime` | `30` | the longest time for the OAuth login |
| `dbFlux.restCompile.compileMaxTime` | `120` | the longest time for a compile |
| `dbFlux.restCompile.exportMaxTime` | `600` | the longest time for an export |

## dbLock

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.dbLock.RestAPIEnabled` | `false` | turns [dbLock](../guides/lock-files.md) on, after a reload of the window |
| `dbFlux.dbLock.RestAPIUrl` | | the address of the schema in ORDS, without `/` at the end |
| `dbFlux.dbLock.RestAPIToken` | | the token from the installation |
