# Level C runs the shell scripts in dbFlow's runner container, not the VS Code host

Level C tests run `dist/shell` scripts inside dbFlow's runner image, against the `db`/`ords`/`nginx` containers of dbFlow's test harness (pinned by a dbFlow ref). They don't start dbFlux commands in a VS Code host. A VS Code host against a real database would test the full path. But it needs Oracle clients on the CI machine, has to drive password prompts and task UI, and would be too flaky to gate a release. The runner image gives pinned client versions and the same topology dbFlow tests against. The cost is that level C alone doesn't prove VS Code launches the task with the right environment. Level A closes that gap: per database command and mode, it compares the provider's script and `DBFLOW_*` environment with a committed **environment snapshot**. Levels B and C replay the same snapshot, so the three levels can't drift apart.

## Considered Options

- **VS Code host under Xvfb, database in compose with published ports**: tests the full path, rejected for flakiness and client installation.
- **Split (chosen)**: scripts in the runner container, environment snapshots as the seam.

## Consequences

- Changing a provider's environment means updating its snapshot. That is intended: the diff shows which scripts see the change.
- Level C is bash, because the runner image has no Node. Levels A and B stay in Mocha.
