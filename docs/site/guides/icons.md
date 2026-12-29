# Use the dbFlux icons

dbFlux has its own file icons: the folders of the project structure, like `apex`, `tables` or `packages`, each have an icon, and you can tell a package specification (`.pks`) from its body (`.pkb`).

![The folder tree of a project with the dbFlux icons](../images/icons/tree.png)

## Turn them on

Run **Preferences: File Icon Theme** and choose **dbFlux Icons**.

VS Code uses one icon theme at a time, so dbFlux Icons replaces your current one in all windows. To use it only in one project, add this to its `.vscode/settings.json` instead:

```json
"workbench.iconTheme": "dbflux-icons"
```

## Folders without an icon

VS Code finds the icon by the name of the folder, wherever the folder is:

- Folders with general names, like `init`, `patch`, `pre` and `post`, have the normal folder icon.
- If you changed the name of the `db` folder with `dbFlux.mapping.dbFolder`, it has the normal folder icon too.
