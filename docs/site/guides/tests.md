# Run tests

dbFlux runs [utPLSQL](https://www.utplsql.org) tests. They need a SQL*Net connection, utPLSQL in the database, and test packages in `db/<schema>/tests/packages`. To write your first test, follow the tutorial [Tests and code coverage](../tutorials/testing.md).

## Run the current package

Press ++ctrl+alt+t++ in a test package.

![The test package on the left, the report with the passed tests on the right](../images/testing/passed.png)

To run a single test, select the name of its procedure in the specification first.

## Run all tests

Run **dbFlux: Execute utPLSQL tests**. If there are several schemas, choose the ones to test.

## Measure code coverage

Press ++ctrl+alt+shift+t++ in a test package and choose the packages to measure. The report shows which of their lines the tests ran. It loads its scripts from the internet.

## Get an HTML report

By default, the report shows the output of utPLSQL as text. For a report with a total and one section per package:

```json
"dbFlux.test.Output.Format": "HTML Report"
```

## Find the results

The results are in `tests/results`. dbFlux adds this folder to your `.gitignore` if there is one. A failed test also fails the task.

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.test.Output.Format` | `ANSI Console` | the report: `ANSI Console` or `HTML Report` |
