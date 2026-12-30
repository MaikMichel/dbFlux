# Change Log

## [Unreleased]

**Upgrading from 5.x:** the breaking changes, and what to do about them, are in [Upgrading to 6.0.0](https://maikmichel.github.io/dbFlux/migrating/#upgrading-to-600).

- New: File icon theme "dbFlux Icons" with icons for all dbFlow project folders and for PL/SQL, SQL, JS, CSS and other common files
- New: REST connection mode (CONN_MODE=REST) now supports almost all features of the SQLNET mode (requires rest_compile with `api_level` 4 on the server, see the breaking changes below):
  - Compile Schemas (invalid/all objects)
  - Export APEX Application and APEX Plugin
  - Export Static Files and Plugin Files (all or current)
  - Remove current Static File
  - Export DB Schema and DB Object (dbms_metadata)
  - Export REST Modules
- New: Setting `dbFlux.restCompile.exportMaxTime` (curl --max-time for export downloads, default 600s)
- New: #30 REST without OAuth (`REST_USES_OAUTH=FALSE`, installed with `install_no_oauth.sql`): the client token is the only credential
- New: #30 `REST_PROXY` (what `curl --proxy` takes, SOCKS proxies included) is used for every REST request, except to a host in `NO_PROXY`
- New: curl timeouts for REST compile are configurable via VS Code settings
- New: REST connection mode is selectable in the dbFlux and dbFlow configuration panels, and `dbFlux: Show REST Compile Installation Guide` shows how to install the server side
- New: Webview configuration panel for dbFlux projects: marks empty required fields, tests the REST connection, and offers to create the project folders when they do not exist yet, with or without the scripts for the database users, the APEX workspace and `db/_setup/install.sql`
- New: REST compile shows the `log_results` table with ISO timestamps
- New: Webview configuration panel for dbFlow projects (shows a hint when the project mode is not saved yet)
- New: #67 dbFlow config panel has a field for the ORDS alias: the REST URLs are built from prefix and alias instead of prefix and workspace name. The default for a new project is the lowercase app schema.
- New: `VAR_LIST` substitutions are expanded during SQL compilation
- New: Synonyms folder is created when initializing a dbFlux project
- New: SINGLE over SQLNET warns once per session when the schema folder differs from `DB_APP_USER` and `DB_APP_USER` still holds a proxy grant to a user of that name (leftover proxy setup, `user_proxies`). The objects are created in `DB_APP_USER`; the compile still runs
- Chg: **Breaking** - SINGLE projects always connect as plain `DB_APP_USER` (no proxy) and per-schema secrets are ignored. Projects relying on a proxy (e.g. `deploy_user[myschema]`) now connect directly as `DB_APP_USER`. This also applies to dbFlux projects without a stored project mode that are detected as SINGLE
- Chg: Missing project mode is inferred from the schema folders under `db/` and the configured schemas (never saved automatically)
- Chg: Saved configuration is applied live and settings are reloaded on each SQL CLI run
- Chg: #32 dbFlow config panel and project generator use `CLEAR_SCHEMA_ON_INIT` (opt-in, default `NO`, as in dbFlow 4.0.0) instead of `DO_NOT_CLEAR_SCHEMA_ON_INIT`; saving the panel drops an old `DO_NOT_CLEAR_SCHEMA_ON_INIT` line
- Chg: App password prompt is skipped when every schema has its own password
- Fix: Schema secrets no longer end up in the app password; schema passwords are resolved case-insensitively and take precedence
- Fix: Files in `db/_setup` connect with the admin credentials
- Fix: Saving the dbFlow config panel keeps hand-maintained settings
- Fix: #88 Saving the dbFlow config panel keeps the schema and workspace names of `build.env`, also with a new project name or project mode; only missing ones are derived from the project name
- Fix: #132 The dbFlow config panel offers Save in a cloned project, which has no `apply.env` yet, instead of Save & Initialize, which rewrote `build.env`
- Fix: #138 dbFlow config panel - the App ID Map is read from and saved as `APP_ID_MAP`, the name dbFlow 4.0.0 uses; an old `REST_APP_ID_MAP` moves there with the next save. The dbFlux config panel no longer has the field, which had no effect
- Fix: Enable FlexMode moves the plugins too; before, dbFlux did not find them any more
- Fix: Pressing Esc in Set Schema Password keeps the stored password; only an empty one deletes it
- Fix: #30 REST - saving the dbFlow config panel keeps `REST_SQL_URL` and `REST_OAUTH_TOKEN_URL` unless the prefix or the ORDS alias is changed. New token URLs contain the ORDS alias (`<prefix>/<alias>/oauth/token`), as the install script prints them
- Fix: REST - HTTP errors without JSON body fail the run, `^NAME` is expanded longest first, the entered API key is used, no more `undefined` credentials and credentials are no longer logged
- Fix: REST - Basic auth for the OAuth token flow, SQL compile payloads are sent as zip, SQL CLI check is skipped in REST mode
- Fix: dbFlow config panel - values with blanks or brackets (a path, a `(DESCRIPTION=...)` connection) are written quoted to `apply.env`
- Fix: #30 REST - wrong credentials (401/403) are reported as such, a rejected request shows the message of the server, and every failed REST task exits non-zero
- Fix: #30 REST - compile errors and warnings that arrive with a successful answer are shown as problems, with the file they belong to
- Fix: #30 REST - parameters are sent as headers with hyphens, so proxies no longer drop them, and Compile Schemas applies the warning settings
- Fix: #30 REST - credentials are no longer visible in the process list
- Fix: #30 REST - of an HTML error page (ORDS answers a wrong URL or a refused access token with one of 450 KB) only the text is shown
- Fix: Connection config is validated in dbFlux project mode
- Chg: #95 Oracle messages are English instead of always German, unless you set `NLS_LANG`: its language and territory are used, always with UTF-8. Number and date formats stay as they were; month names and the sort order now follow the language, so set `NLS_LANG=GERMAN_GERMANY.AL32UTF8` if your scripts need the German ones
- Fix: #96 A command that needs a complete configuration says what is missing instead of doing nothing, and the dbFlux config panel marks the schemas as required
- Fix: #89 Reset password is available in dbFlux projects too: it forgets the passwords you entered in this session, saved ones stay
- Fix: #96 REST - a dbFlux project set up in the config panel is no longer treated as incomplete
- Fix: #97 The Project Mode dropdown of the config panels is readable in a project without a saved mode
- Fix: #139 A new dbFlow project is active right after Save & Initialize; before, the window had to be reloaded
- Fix: #139 The export and test commands show the real error; before, every error was reported as a missing SQL client, in REST mode too
- Fix: #139 With another name for the `db` folder (`dbFlux.mapping.dbFolder`), schema and object exports, the utPLSQL package commands and Add Custom Trigger Run use that folder
- Chg: #139 Add Custom Trigger Run is not offered in REST mode, where triggers never run; `ctrl+alt+g` is bound only in dbFlux and dbFlow projects; the three Wrap Selection commands have different titles
- Fix: #142 Run SQLcl and Run SQL+ - the message VS Code shows when the client fails no longer contains the password
- Fix: #145 SQLNET - a task that fails with an ORA number that is a multiple of 256 (e.g. ORA-01536, quota exceeded) no longer looks successful, and Compile Schemas fails when the compile run itself raises an error
- Fix: #145 Opening the dbFlow config panel no longer changes the deployment user (`demo` to `demo_depl` or back); it follows the project mode only when you change it
- Fix: #145 dbFlow config panel - an old `REST_APP_ID_MAP` moves to `APP_ID_MAP` also when the same save switches to SQLNET
- Fix: #145 Export DB Object (current) and Lock current File are available with another name for the `db` folder
- Fix: #143 The Wrap Selection with Logging Method commands are in the command palette when text is selected
- Fix: The `OS-Time` line in the terminal no longer ends in `,5N` on macOS
- Fix: #15 dbLock locks only files of the project below `db/` and `static/`; the button in the dbLock view says so for any other file. Unlock current File is offered for every file, so a lock set by accident can be removed
- Fix: #16 A new, empty file is filled with the snippet dbFlux ships for its object type also without a PL/SQL extension, and never the file that was open before
- Fix: Wrap log commands no longer fail without an active editor
- Fix: utPLSQL code coverage and the HTML Report had no content with SQLcl
- Fix: Custom trigger calls with SQLcl: the generated file keeps its line breaks and long lines
- Fix: A custom trigger run or call that fails, or whose file is missing, now fails the task (the other triggers still run), and the error text of a failed call is no longer run as a script
- Fix: Dragging a whole table from the column viewer with a column snippet put the column name in place of the table name
- Fix: Create Object and Add .hook file no longer overwrite the files of an object or hook that already exists; they open the file and create only what is missing
- Fix: Custom trigger runs and calls failed with ORA-01017 when the app password is entered for the session and not stored
- Fix: #71 Compile current File over SQL*Net fails and stops when a file included with `@` is missing, and names the file; before, the rest of the file ran and the task was green
- Fix: #70 Add Schema with a numbered folder name (`03_logic`): the user script creates the schema without the number
- Fix: Uploading a static or plugin file that fails (e.g. the app or the plugin does not exist) now fails the task and leaves the upload file in place
- Fix: FLEX - Compile current File on a plugin file failed (`plugin/<schema>/<workspace>/f<id>/...` was not understood)
- Fix: Uploading a static or plugin file: the plugin folder is matched case-insensitively, like Export Plugin Files does (Export APEX Plugin too), a subfolder may have the name of the plugin, and the upload file goes to `dist/` of the project also when the project itself lies below a folder named `src`
- Fix: FLEX - numbered schema folders (`02_app`) in `apex/` and `rest/`: exporting all applications or REST modules connects to the schema without the number, and the scripts of Add Workspace name it that way
- Fix: REST - Compile current File on a static or plugin file sent the source file to be run as SQL. It now sends the upload script, moves it to `dist/` and prints the reference, like SQLNET
- Fix: REST - Compile current File on `install.sql` of an application imports the application into the target application ID (`impapp`); before, it sent only the list of its files. It no longer needs a workspace in the project configuration: the server imports into its own
- Fix: Compile Schemas: once a schema held a utPLSQL suite, the problems of every package pointed to `tests/packages`. In FLEX projects with numbered schema folders (`02_app`) the problems now open the file
- Fix: Execute utPLSQL tests on several schemas: the console log of each schema in `tests/results` starts with its own connection, not with that of the next schema
- Fix: "Reload dbFlux" failed when dbLock was enabled (commands already registered); reload errors are now reported (#42)
- Fix: Custom trigger runs and calls fail when the password contains a space (sqlplus and SQLcl printed their usage text instead of connecting)
- Fix: The VSIX is built from a fresh `tsc` run and no longer ships dev files, README recordings or the unused esbuild bundle (23.6 MB → 3.6 MB); the changelog prompt after an update now uses VS Code's global state and opens the packaged changelog on case-sensitive file systems
- Fix: Compile current File on a report file shows an error when the created SQL file can't be opened
- Fix: "Add FeatureSet as SubModule" copied the files into `db/undefined` when the schema question was cancelled; now it copies nothing, and "Sync FeatureSet from SubModule" asks again
- Fix: "Refresh locked state of files" updates the dbLock view too, not only the marks of the files
- Fix: Export Static Files and Plugin Files exported no file with SQLcl
- Fix: Export Static Files, Plugin Files, DB Schema and DB Object fail and show the output of the SQL client when it is no readable export, instead of reporting "export done"
- Fix: Execute utPLSQL tests / test with current Package: the report did not open with the output format `ANSI Console` (the default), because the installed extension came without the module that creates it
- Chg: Execute utPLSQL tests / test with current Package: a failed or errored test now fails the task, and so does a run that ends with an Oracle error instead of a result. The report still opens. Code coverage is unchanged
- Chg: #117 The dbFlux configuration panel suggests SingleSchema, with the folder name as App Schema, for a project that is not configured yet and has one schema folder below `db/`; before, it suggested FlexSchema
- Chg: Initialize Project structure opens the configuration panel instead of asking step by step
- Fix: The scripts that create the database users contain the password as entered (`&`, `<` and quotes were changed) and no longer print it
- Fix: Add Schema grants the proxy connection to the configured `DB_APP_USER` instead of `<project>_depl`
- Chg: Minimum required VS Code version is now 1.120.0
- Chg: Updated dependencies and development toolchain: TypeScript 5, ESLint 10 (flat config), `@types/node` 25, `@vscode/test-electron`; all `npm audit` vulnerabilities resolved
- Chg: **Breaking** - #30 REST mode follows the rest_compile client contract of dbFlow 4.0.0. To keep using it:
  - Upgrade the server to the rest_compile of dbFlow 4.0.0: every REST command, compiling a single file included, now needs `api_level` 4 or higher. Re-run the install script (dbFlow projects: update the `.dbFlow` submodule and run `.dbFlow/setup.sh --refresh-rest-setup` first). The upgrade recreates the `rest_compile_logs` table empty
  - Set `REST_CLIENT_TOKEN` (`apply.env`, environment or dbFlux config panel): every request sends the client token, without it no REST command starts. The install script prints it once, when it creates the token (also on the upgrade of an installation without one); `exec rest_compile.rotate_client_token` creates a new one
  - Use `https://`: `http://` URLs are refused unless `REST_ALLOW_HTTP=TRUE`
- Chg: #30 Environment variables win over the stored values for `REST_CLIENT_TOKEN`, `REST_OAUTH_BASIC_B64` and `REST_ALLOW_HTTP`
- Chg: #30 REST install guide takes the script from the project (`db/_setup/rest_compile`) and says when the `.dbFlow` submodule or the copy is out of date; without `.dbFlow` it saves the script of the dbFlow release 4.0.0 instead of the `develop` branch
- Chg: **Breaking** - Projects configured only with `xcl.yml` / `.xcl/env.yml` are no longer detected. Migrate them to dbFlow (`build.env` + `apply.env`) or initialize them as dbFlux project
- Chg: Commands that need a SQL*Net connection are hidden in REST mode and refuse to run when called anyway: utPLSQL tests and code coverage, Run SQLcl/SQL+, Run trigger for current File, Enable FlexMode, Convert Project to dbFlow. Compiling files in `db/_setup` is refused in REST mode before asking for admin credentials

## [5.7.0 - 2025-02-19]
- New: Command to Set Schema Password to have a dedicated user/pass per schema
- New: Command "Add Custom Trigger Run" so you don't have to do it manually
- Chg: Add some grant and revoke logic when exporting schema
- Chg: use more printf instead of echo in bash scripts
- Fix: some typos
- Fix: Test-Packages do not have to start with prefix "test_"

## [5.5.2 - 2024-06-29]
- Add ask to add apexplugin.json when adding Plugin

## [5.5.1 - 2024-06-29]
- Fix: Wildcard export of Application and Static Files

## [5.5.0 - 2024-06-16]
- Fix: Export Schema with Lob-Columns
- New: Command to Add a plugin to folder
- New: Command to Export a plugin into a folder (created by new Command Add Plugin)
- New: Command to Compile/Upload JS, CSS and Binary Files to a specific plugin (created by new Command Add Plugin)
- New: Command to export (current or all) static plugin files


- New: Add another lib to convert ansi output to html
- Fix: Getting current working file on WSL

## [5.3.0 - 2024-03-17]
- Fix: Output to console with leading spaces when running unit tests
- Fix: Remove parameter skipExportDate from Application Export

## [5.2.0 - 2024-02-08]
- New: Add command to execute utPLSQL code coverage
- Fix: Modified description for column snippets

## [5.1.0 - 2024-02-08]
- Add: Use different hook templae for global hooks
- Add: Small information messages will close themselves
- Add: Use SecureStore-API to persist secret in dbFlux-Mode
- Fix: Hide View commands in palette
- Fix: Cancel promise wizard, when canceling selection of dragged snippet

## [5.0.0 - 2024-02-04]
- New: Add command to create Snippets based on ObjectType / Folder. So that they will appear, when you will create a new file
- New: Add Feature *dbStruct* - Add TreeView, that will show columns infos based on tables you added
- New: Add command to add tables to dbStruct
- New: Add Context-Menus to selected table or column to write columns to clipboard.
- New: Add DropProvider on dbStruct. You can drop selected columns into editor. Here you have the option to set a columns list or choose your own snippet, that will be executed for each selected column.
- New: Add command to create Snippets for dragging columns into the editor.
- New: Added many debug and info messages so that users can provide output from dbFlux - channel
- New: Setting to select logging level (Default = INFO)
- Add: dbLock treeview shows a welcome message
- Fix: dbLock treeview will only show when feature is enabled
- Fix: dbLock will show a Error, when enabled but no REST-Url is defined
- Fix: Bug on compiling an APEX - file, when previousliy runned the install.sql in an APEX - folder
- Fix: Running global hook-files, withou schema name.




## [4.9.3 - 2023-12-13]
- Fix: Missing colors in ZSH on Mac
- Fix: Call to SQL+ or SQLcl in Linux/Mac
- Fix: Validation of URL when adding a FeatureSet

## [4.9.0 - 2023-10-29]
- New: Add command to Add and Sync FeatureSets as Git SubModule (Customized Repos including instructions how to copy files from)
- Fix: Promise Error in dbFlow creation wizard
- Fix: dbLock add missing refresh
- Fix: geting undefined from process.env in WSL

## [4.8.0 - 2023-07-14]
- New: Add Option to copy column with tablename using Ctrl+Alt+A
- Fix: issue when compiling apex/**/install.sql on Mac
- Fix: extract current package name when file does not start with "test_"
- Fix: Ending triggerline in dbf snippets
- Fix: Erroroutput when uploading CSS or JS when SQLplus errorlogging is on


## [4.7.0 - 2023-07-04]
- New: Install APEX Applications to target APP ID, when comipiling apex/*/f###/install.sql
- New: Store selection of schemas when compiling all or testing all
- New: Add option to pass additional arguments to apex export
- Fix: HTML Output
- Fix: Run triggers only

## [4.6.0 - 2023-07-01]
- New: Add command to export meta data from current table file as JSON (this will make more sense in upcomming releases)
- New: Add command to copy selected method name with package name and dot to clipboard (Ctrl+Alt+A)
- New: Add option to enable error logging on DDL (SQL[plus|cl] > set errorlogging on)
- New: Add option to display test results as HTML Report
- New: Modified test command to execute only selected test method
- Fix: Enablement of commands which depends on current / active file
- Fix: Consistent wording of command titles
- Fix: some refactorings

## [4.5.0 - 2023-03-24]
- New: Command to initialize a dbFlow project
- New: Export all REST Modules like all Applications
- Fix: Wrong folder on export
- Fix: Error when Exporting All Application in Flex Mode
- Some small improvements

## [4.4.0 - 2023-03-05]
- New: Add or define options in settings to call methods based on compiling file, save the output and run that generated file
- Fix: Output error or warning messages as one file due to a big in VSCode consering multiline-problem matcher
- Fix: Some refactoring using bash files

## [4.3.0 - 2023-01-23]
- New: Add option to compile all or just invalid objects
- New: Add command "Add .hook file"
- New: Add Command "Convert Project to dbFlow - Project"
- Fix: Set warning level prior compile point
- Fix: Schema assignment in create workspace and workspace user scripts #8
- Fix: Clear question of schema name with validiation to reflect that project name will be part of schemas #7
- Fix: Modified call to base64 to work with MacOS
- Fix: Add workaround to fix the wrong problem matcher interpretation

## [4.2.1 - 2022-11-21]
- New: Viewpanel to show locked files wehn using dbLock
- New: Option to export all Applications in folder
- Fix: Query to get static files to remove
- Fix: Build Connection String when single schema mode

## [4.1.0 - 2022-11-01]
- Feature: New Command "Run trigger for current File" to run defined Triggering Expression for current file without running the file itself
- Feature: New Commands "Run SQLcl / Run SQL+" to run your SQLcli in terminal panel
- Feature: New Command "Remove Static Application File (current)" to remove current APEX Application Static File from APEX Metadate itself

## [4.0.6 - 2022-10-24]
- Fix: Export static files and schema when SQLcl is prefered
- Fix: FK Constraint Snippet missing closing bracket
- Fix: Name of Deploymentuser and Schemauser on dbFlux Mode when Single ProjectType

## [4.0.0 - 2022-09-13]
- Feature: Add dbLock > Lock and unlock files like APEX Pagebuilder
- Feature: Add export Static Application Files to static folder
- Feature: Add support for obfuscated apply.env, when using dbFLow
- Refactor: Tuning Task creation
- Refactor: Change error output when exporting schema or static files
- Refactor: Remove VM options when using SQLcl
- Refactor: Add keywords to package.json
- Fix: Compile Schema won't show items in bin/trash
- Fix: Modified snippet to be more consistent


## [3.4.1 - 2022-07-15]
- Fix: Compile File on Windows vs MacOS

## [3.4.0 - 2022-07-14]
- Fix: Path Problem on Windows with upper or lower driveletter
- Fix: Blank Lines when splitting and joining table files
- Feature: Scan for dependent files will place the files in correct order like dbFlow does
- Feature: Add support or type spec and body (.tps, .tpb)
- Feature: Reveal REST Folder when GotoFolder is executed
- Feature: Export Schema or Object implemented

## [3.3.0 - 2022-05-23]
- Modified Command: "Goto Folder"
  - Now you can go to static and report folder, too
- Modified Command: "Compile File"
  - if your file is located outsite of (db, apex, static, rest) you are prompted to enter target schema
- New Command: "Scan for dependent files"
  - When you run that command (you have to focus on a table-file) dbFlux will scan your constraint, indexes and trigger folders for files that contain the tablename and place a corresponding split command to that tablescript.

## [3.2.1 - 2022-05-16]
- New Command: "Goto folder" `Ctr+Atl+g`
  - Pick a folder and reveal it in explorer pane
- New Command: "Create TableDDL File" `Ctrl+Alt+d`
  - Create a DDL File based on changes of the picked table script


## [3.1.2 - 2022-04-26]
- Some BugFixes
- Match handling of project mode (SINGLE|MULTI|FLEX) like dbFLow

## [3.1.1 - 2022-04-07]
- Reuse WebView when displaying output of utPLSQL Unit Tests

## [3.1.0 - 2022-03-25]
- Ask for schema, when executing a *.sql file inside reports folder
- Exclude .setup (xcl Setup Folder) from target schemas like _setup
- Fix Error when splitting a file none existent folders
- Fix Error on MacOs when zsh is parsing parameters
- You can now execute hook files (filename nust reflect a schema inside db folder)
- You can now execute files inside _setup folder as configured admin user
- When creating objects all possible folders are displayes (the don't have to exist at this moment)
- You can now define logger command or dbms_output to wrap with your current selection by hitting ctrl+alt+w (up | down | w)


## [3.0.2 - 2022-02-21]
- Fix Split and Join when Line Endings are CRLF

## [3.0.1 - 2022-02-21]
- Always save current file before building. This fixes css and js upload timing bug
- Backup APP to export before removing it. In case of error, it get's retored

## [3.0.0 - 2022-02-20]
- Fully rewritten codebase
- New Feature FlexMode Mode
  - Add variable Schema on top level folders
    - apex
    - db
    - rest
    - static
  - Add workspace folders underneath apex
  > ... see Documentation for additional help
- New Command `Compile selected Schemas`
- New Command `Open corresponding Spec or Body`
- Split and Join Files are now works without relative path prefix
- Includes Snippets for index and constraint creation
- new Subfolder `patch` inside `dml` and `ddl`, so pre and post go here on new projects
- SubFolder `tablel_ddl` is now under tabled directory
- Remove APEX AppFolder prior export to reflect removed files

## [2.5.1 - 2022-01-11]
- Fix resolving DBSchema from path

## [2.5.0 - 2022-01-11]
- Add commands to split or join files, when content is seperated by "-- File: ../relative/path/to/file.sql"

## [2.4.0 - 2021-09-26]
- fix workspace creation scripts, no reference to APEX Schema
- Add option to focus problem panel when errors or warnings exists

## [2.3.0 - 2021-09-26]
- Add option to create workspace and workspace user when initializing projectfolder
- Additionaly output reference to static file when upload from static-subfolder

## [2.2.0 - 2021-09-16]
- New feature: new command (dbFlux: Create Object) which creates a file in specific folder
- New feature: new files will be filled by a snipped if exists for defined folder (users can overwrite that)
- fix how a SingleSchema is recognized in XCL projects
- fix wrong call to open config-files when configuration could not be read successfuly

## [2.1.0 - 2021-09-13]
- some fixes concerning password validation
- after initialize project a welcome help page is displayed

## [2.0.0 - 2021-09-10]
- RENAMED dbFlow-vsce to **dbFlux**
- dbFlux knows 3 modes
  - dbFlow: configuration is read from build.env and apply.env
  - xcl: configuration is read from xcl.yml and .xcl/env.yml
  - dbFlux: configuration is read from workspace state
- you can now create workspace structure and configuration from command: dbFlux:Initialize Project structure
- any file stored below db/_setup - is executed by configured admin user
- some small improvements

## [1.1.3 - 2021-08-25]
- Check xcl config at .xcl/env.yml
- fix password input when not given
- some small improvements

## [1.1.2 - 2021-08-18]
- Fix display of multiple Errors or Warnings in problem matcher
- Display OS-Time on compile with bash
- Configure recognized FileExtensions (sql, pks, pkb, ...)

## [1.1 - 2021-07-13]
- new option to enable or disable colored output when compiling
- fix executing tests on original package (Ctrl+Alt+t on example_util will run tests for package test_example_util)

## [1.0.1 - 2021-07-13]
- set xcl.yml as leading file check
- Introduced new outputChannel dbFlux for further logging

## [1.0.0 - 2021-07-12]
- Fixed Bug in triggering Call-Definitions
- Compile-Mode is now determined by file extension not by language
- Invalid Javascript-Code message form terser is now fetched end rejected

## [0.9.0 - 2021-06-28]
- Check if sql or sqlplus executable is on path before execution

## [0.8.0 - 2021-06-09]
- Fix wrong error output on package spec when body has errors
- Execute tests for current package

## [0.7.0 - 2021-06-09]

- Allow blanklines in SQLPlus
- Allow serveroutput on triggered files

## [0.6.0 - 2021-06-01]

- Support colored output on Git-Bash
- Execute tests on selected schemas
- Enter password via Input when not stored in configuration files (dbFlux/xcl)


## [0.1.0 - Beta - 2021-05-04]

- Initial release