# PROTOTYPE for #86, not for merging

Playwright drives a clean VS Code profile with the packaged dbFlux against a real database container and takes the pictures in `pictures/`.

- `ext.mjs` installs `xyz.plsql-language`; the dbFlux VSIX is installed the same way into `ext/`.
- `run.mjs` runs the sequence (about 50 s): configuration panel, setup scripts, table, package with an error.
- Database: `docker run -d --memory 2500m -p 127.0.0.1:1521:1521 <dbflow-test-db image>`; the passwords in `run.mjs` are the public ones of that test image.
- Use the VSIX, not `--extensionDevelopmentPath`: the development host forces its own theme and title.
- The workspace path must be the real one (`/private/tmp`, not `/tmp`).
- For English messages `NLS_LANG` and `LANG` were changed in the installed copy of `dist/shell/_lib.sh`.
