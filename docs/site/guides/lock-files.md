# Lock files

With dbLock, a team that shares a database marks the files somebody is working on. dbFlux doesn't compile a file that another user has locked.

!!! note "Preview"

    dbLock is a preview, things might still change.

## Set up dbLock

One person installs the service, a small REST API on ORDS, into any schema of a database your team can reach:

1. Download [dblock_1.0.0.sql](https://github.com/MaikMichel/dbLock/blob/HEAD/release/dblock_1.0.0.sql). Use a schema without a table named `locked_files`, because the script drops it.
2. Run the script in that schema with SQL*Plus. At the end it prints a token. The token is shown only once, so keep it.

Everybody in the team then does this:

1. Add the settings to your user settings. In the settings of the project, the token would end up in Git.

    ```json
    "dbFlux.dbLock.RestAPIEnabled": true,
    "dbFlux.dbLock.RestAPIUrl": "http://localhost:8080/ords/dblock",
    "dbFlux.dbLock.RestAPIToken": "<the token>"
    ```

2. Run **Developer: Reload Window**.

Locks belong to a project name, so everybody has to use the same **Project Name** in the configuration.

## Lock and unlock a file

Open a file below `db` or `static` and run **dbFlux: Lock current File**. When you are done, run **dbFlux: Unlock current File**.

A file you locked has a pencil next to its name, a file somebody else locked has a padlock. If you compile a file with a padlock, dbFlux only shows who locked it.

!!! warning

    A lock is a sign for the team, not a protection. Everybody can unlock every file, and only compiling the file itself is stopped: **dbFlux: Compile selected Schemas** doesn't look at locks.

## See all locked files

The view **dbLock** in the Explorer lists the locked files by user. Click a file to open it.

dbFlux reads the locks when VS Code starts and when you lock or unlock a file. To see new locks of others, click the refresh button of the view. **dbFlux: Refresh locked state of files** updates only the marks next to the file names.

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.dbLock.RestAPIEnabled` | `false` | turns dbLock on, after a reload of the window |
| `dbFlux.dbLock.RestAPIUrl` | | the address of the schema in ORDS, without `/` at the end |
| `dbFlux.dbLock.RestAPIToken` | | the token from the installation |
