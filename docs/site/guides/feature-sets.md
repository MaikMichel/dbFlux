# Share code with feature sets

A feature set is a Git repository with files for several projects, for example a package with utPLSQL tests. dbFlux copies the files into your project, so they are part of your deployment, and tells you about new versions.

## Add a feature set

Your project has to be a Git repository.

1. Run **dbFlux: Add FeatureSet as SubModule** and enter the URL of the repository, for example `https://github.com/example/quality-checks.git`.
2. If the feature set asks for a schema, choose one. If you cancel, dbFlux copies nothing; **dbFlux: Sync FeatureSet from SubModule** asks again.
3. Commit the new files:

| Path | Content |
|---|---|
| `.featureSets/<repository>` and `.gitmodules` | the repository as a Git submodule |
| `.featureCatalog` | the feature sets of the project, with their versions |
| for example `db/hr/tests/packages` | the copied files |

## Update a feature set

1. Get the new version of the submodule. dbFlux doesn't do this for you:

    ```bash
    git submodule update --remote
    ```

2. Run **dbFlux: Sync FeatureSet from SubModule** and choose the feature set. If the version has changed, dbFlux also offers this the next time VS Code starts.

!!! warning

    The sync overwrites the copied files, also those you have changed. Only files the author marked as `initial` stay as they are.

## Write your own feature set

Create a Git repository with the files and a `manifest.json` in its root folder:

```json
{
  "feature": "qualityChecks",
  "version": "1.0.0",
  "replacers": [
    {
      "title": "Choose the schema of the application",
      "marker": "{APP_SCHEMA}",
      "type": "SCHEMA"
    }
  ],
  "instructions": [
    {
      "file": "src/ut_quality_config.pks",
      "target": "db/{APP_SCHEMA}/tests/packages/ut_quality_config.pks",
      "initial": true
    },
    {
      "file": "src/ut_quality.pks",
      "target": "db/{APP_SCHEMA}/tests/packages/ut_quality.pks"
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `version` | increase it with every release, otherwise dbFlux doesn't report the new version |
| `replacers` | questions to the user: `title` is the question, `marker` the text in `target` that the chosen schema replaces |
| `file` | the file in your repository |
| `target` | where it goes in the project |
| `initial` | `true`: copy the file only if it doesn't exist yet, for example a configuration |
| `force` | `true`: copy the file even if it is `initial` |

- The marker is replaced only in `target`, not in the content of the files.
- If the root folder has a `readme.md` or a `changelog.md`, dbFlux offers to show it after each copy.
