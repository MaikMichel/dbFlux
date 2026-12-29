# Install dbFlux

1. Open the Extensions view in VS Code, search for **dbFlux** and click **Install**. dbFlux 6 needs VS Code 1.120 or newer.
2. Install an extension for the language PL/SQL, for example [PL/SQL](https://marketplace.visualstudio.com/items?itemName=xyz.plsql-language). It adds the highlighting, and the snippets of dbFlux that start with `dbf.` need it.
3. Install the programs for your connection. dbFlux starts them from your `PATH`:

| Connection | Program | Used for |
|---|---|---|
| SQL*Net | `sqlplus` | running your files |
| SQL*Net | `sql` (SQLcl) | exporting APEX applications, APEX plugins and REST modules |
| REST | `curl`, `zip`, `unzip` | compiling, uploading and exporting |
| REST | `jq` | logging in with OAuth, and showing errors in the Problems panel |

With SQL\*Net you can also [use SQLcl for everything](guides/compile.md#use-sqlcl-instead-of-sqlplus) and leave out SQL\*Plus.

To check a program, start it in a terminal, for example with `sqlplus -V`. If you changed the `PATH`, quit VS Code completely and start it again.

## On Windows

The scripts of dbFlux run in `bash`, which comes with [Git for Windows](https://gitforwindows.org). Make Git Bash the default terminal in your settings, because dbFlux starts its scripts there:

```json
"terminal.integrated.defaultProfile.windows": "Git Bash"
```

For a REST connection, install `zip` and `jq` yourself: Git for Windows doesn't include them.

`bash` has to be on your `PATH` too, for **dbFlux: Run SQL+** and **dbFlux: Run SQLcl**.

## Next steps

- Follow the tutorial [Your first project](tutorials/first-project.md).
- Read about the [kinds of projects](reference/projects.md), then [set up your own](guides/dbflux-project.md).
- If something doesn't work, see [Solve problems](guides/troubleshooting.md).
