# Solve problems

## See what dbFlux does

Run **Output: Show Output Channels...** and choose **dbFlux**. If that isn't enough, log more and run **Developer: Reload Window**:

```json
"dbFlux.loggingMode": "DEBUG"
```

The output of SQL*Plus and SQLcl is in the terminal, not here.

## A command is missing

Look at the status bar first. If it shows neither **dbFlux** nor **dbFlow**, the folder has no configuration yet: run **dbFlux: Initialize Project structure (dbFlux)**.

In a configured project, dbFlux hides commands that don't fit:

| Command | Not available |
|---|---|
| **dbFlux: Run SQL+**, **dbFlux: Run SQLcl** | over REST |
| **dbFlux: Set Schema Password** | in `SingleSchema` projects |
| **dbFlux: Reset password** | in dbFlux projects |
| **dbFlux: Lock current File** | until [dbLock](lock-files.md) is turned on |

## No executable found on path

dbFlux starts `sqlplus`, `sql` (SQLcl) and `bash` from your `PATH`.

1. Check in a terminal outside VS Code that the program starts, for example with `sqlplus -V`.
2. Quit VS Code completely and start it again. A running VS Code doesn't notice a changed `PATH`.

See [Install dbFlux](../install.md) for the programs you need, and for `bash` on Windows.

## ORA-01017: the password is wrong

A password you typed when dbFlux asked for it is kept until you close the window, also a wrong one.

- **dbFlux project:** run **Developer: Reload Window**, and dbFlux asks again. If the password is saved, correct it with **dbFlux: Configure Project structure (dbFlux)**.
- **dbFlow project:** run **dbFlux: Reset password**. If the password is saved, correct it in `apply.env`.

## Current filetype or location is not supported

dbFlux runs only files with the extensions `sql`, `pks`, `pkb`, `tps`, `tpb`, `prc` and `fnc`. If you use others, for example `trg`, add them to the list in the settings:

```json
"dbFlux.extensionsWhichShouldBeHandeldBySqlCli": ["sql", "pks", "pkb", "tps", "tpb", "prc", "fnc", "trg"]
```

Other files, like JavaScript or images, have to be in the `src` folder of an [application](static-files.md) or a [plugin](plugins.md), or in [`reports`](reports.md). The project folder itself has to be open in VS Code, not a folder above it.

## A change has no effect

Run **dbFlux: Reload dbFlux** after you changed `build.env` or `apply.env` by hand. If that doesn't help, run **Developer: Reload Window**.

## Report a bug

[Open an issue](https://github.com/MaikMichel/dbFlux/issues) with the version of dbFlux, your operating system and the lines from the output. Remove passwords, tokens and the names of your servers first.
