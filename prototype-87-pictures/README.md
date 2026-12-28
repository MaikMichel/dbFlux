# PROTOTYPE for #87, not for merging

- `docs/site/tutorials/first-project.md` (A) and `first-project-b.md` (B): the same tutorial in two forms. `docs/site/guides/compile.md`: a guide for comparison.
- See them: `.venv/bin/zensical serve` (setup: `CONTRIBUTING.md`).
- `run.mjs` does the tutorial in a clean VS Code and takes the pictures (about 75 s). It needs `playwright-core`, the packaged dbFlux and `xyz.plsql-language` in `ext/`, `sqlplus`, and the database of `docs/site/tutorials/compose.yml`.
- The VSIX was packaged with Node 22: `vsce` failed on Node 26.
