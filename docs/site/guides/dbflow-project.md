# Use a dbFlow project

A dbFlow project keeps its configuration in two files, so dbFlux and [dbFlow](https://maikmichel.github.io/dbFlow/) use the same one:

| File | Holds | In Git |
|---|---|---|
| `build.env` | the project: name, mode, schemas, workspace | yes |
| `apply.env` | your connection and passwords | no |

dbFlux adds `apply.env` to `.gitignore`. How to build and deploy with dbFlow is in [its own tutorial](https://maikmichel.github.io/dbFlow/tutorial/).

## Start a new project

1. Open an empty folder in VS Code and run **dbFlux: Initialize Project structure (dbFlow)**.
2. Choose the **Mode**:

    | Mode | Creates |
    |---|---|
    | **Generate project** | both files, the project folders and the setup scripts |
    | **Environment only** | both files |

3. Fill in the panel and click **Save & Initialize**.

dbFlux adds dbFlow as the Git submodule `.dbFlow` and runs its setup. If the folder is no Git repository yet, it becomes one.

The names of the schemas and the workspace come from the project name. If yours are different, change them in `build.env`.

## Open a cloned project

A clone has no `apply.env`, so enter your connection:

1. Run **dbFlux: Configure Project structure (dbFlow)**.
2. Set **Mode** to **Apply.env only**. `build.env` then stays as it is.
3. Fill in the connection and click **Save**.

To deploy with dbFlow as well, get the submodule with `git submodule update --init`.

## Change the configuration

- **In the panel:** run **dbFlux: Configure Project structure (dbFlow)**. Changes apply when you save. The names of schemas and workspace and the settings the panel doesn't know stay as they are.
- **In the files:** click **dbFlow** in the status bar to open both. After a change, run **dbFlux: Reload dbFlux**.

**App ID Map** (REST) sets the ID dbFlow installs an application with: `100:200` installs application 100 as 200. Separate several with commas. If you enter a map, list every application in it. dbFlux itself ignores the map and always uses the ID in the script.

If you switch a `MultiSchema` project to `SingleSchema` in the panel, the data and logic schema are removed from `build.env`.

## Turn a dbFlux project into a dbFlow project

Run **dbFlux: Convert Project to dbFlow - Project**. dbFlux writes `build.env` and `apply.env` from your configuration, with the saved app password, and adds dbFlow as a submodule. Then run **dbFlux: Reload dbFlux**: the status bar shows **dbFlow**.

The command is not available over REST.
