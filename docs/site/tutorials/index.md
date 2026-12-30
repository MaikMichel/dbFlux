# Tutorials

Each tutorial is a lesson from start to finish with the same small todo application. Start with the first one. The others bring a ZIP with their starting state, so you can do them in any order.

| Tutorial | You learn to | Also needed |
|---|---|---|
| [Your first project](first-project.md) | create a project, compile a table and a package, fix a compile error | |
| [A project over REST](rest.md) | install rest_compile, connect without SQL\*Net, compile a package | `curl`, `jq`, `zip` and `unzip` |
| [An APEX application](apex.md) | upload JavaScript and CSS, export and install an application | SQLcl |
| [Tests and code coverage](testing.md) | run utPLSQL tests, write a test, find the lines without one | |

All tutorials need:

- VS Code with the extensions **dbFlux** and [PL/SQL](https://marketplace.visualstudio.com/items?itemName=xyz.plsql-language)
- `sqlplus` on your `PATH`
- Docker with 6 GB of memory and about 25 GB of free disk space, for the [tutorial database](compose.yml)
- On Windows: [Git Bash](../install.md#on-windows)
