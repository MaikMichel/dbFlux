# The todo sample project

The starting states of the tutorials on <https://maikmichel.github.io/dbFlux/>. `python3 scripts/build-tutorial-zips.py` builds one ZIP per state into `docs/site/tutorials`; the `docs` workflow does the same before it builds the site.

| Folder | ZIP | Adds |
|---|---|---|
| `rest` | `todo-rest.zip` | table `tasks` and package `task_api`, the result of the first tutorial |
| `apex` | `todo-apex.zip` | `add_task` and `complete_task`, three tasks, application 100, a JS and a CSS file that are not uploaded yet |
| `testing` | `todo-testing.zip` | the test package `test_task_api` |

A state holds the files of the states above it; its own file wins. The first tutorial starts with an empty folder and has no ZIP.

- **Install:** `db/_setup/install.sql`, run as `sys`, creates the user, the workspace and everything else. The scripts for the user and the workspace are not in this folder: they are rendered from `dist/templates`, like those of the configuration panel.
- **No configuration:** VS Code stores the configuration of a dbFlux project, so each tutorial starts with the panel.
- **Application 100** (`apex/db/_setup/app/f100.sql`) is an APEX 26.2 export and needs that version or a newer one. To change it, edit it in the Builder and replace the file with a new export (one file, not split).

After a change, run the state against a new [tutorial database](../../docs/site/tutorials/compose.yml): it has to install without errors, the packages have to be valid, and the test has to pass.
