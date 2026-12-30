# dbFlux

A VS Code extension for Oracle Database and APEX development that works on dbFlux and dbFlow projects and talks to the database over SQLNET or REST.

## Releases

**Client contract**:
The rules a client of rest_compile must follow (minimum `api_level`, credentials, header names, how to read the answer), as written in the "Client contract" section of dbFlow's `scripts/setup/rest_compile/readme.md` at a given dbFlow release tag. dbFlux is one such client; dbFlow's `apply.sh` is the other.
_Avoid_: REST API spec, interface

**Minimum api_level**:
The lowest rest_compile `api_level` a dbFlux release accepts for every REST call. Any higher level is accepted; there is no maximum.
_Avoid_: required version, supported version

**Aligned release**:
A dbFlux release that implements the client contract of one named dbFlow release, ships after that dbFlow release is tagged, and was smoke-tested against a rest_compile installed from that tag. dbFlux 6.0.0 is aligned with dbFlow 4.0.0.
_Avoid_: joint release, synchronized versions

## Projects

**dbFlux project**:
A project whose configuration dbFlux keeps in VS Code. It needs no dbFlow.
_Avoid_: dbFlux mode, project type

**dbFlow project**:
A project configured by dbFlow's `build.env` and `apply.env`, which dbFlux reads and writes.
_Avoid_: dbFlow mode, project type

**Project mode**:
How a project is split into schemas: SINGLE, MULTI or FLEX. Both dbFlux projects and dbFlow projects have one.
_Avoid_: project type, schema mode

**Connection mode**:
How dbFlux reaches the database: SQLNET or REST.
_Avoid_: REST project type, connection type

## Tasks

**Run request**:
The arguments of one task run (compile mode, selected app, test mode, ...), handed from a command to the task provider of its type. The provider takes it once; without a pending run request a provider returns no task.
_Avoid_: task args, provider state

## Reports

**Report type**:
A folder under `reports/` that holds a `template.sql`, the template every report file in that folder is merged into.
_Avoid_: report folder, report template folder

**Report upload file**:
The SQL file dbFlux generates from one report file and the template of its report type, placed where the user picks. Compiling it is a separate, later step by the user; generating it compiles nothing.
_Avoid_: report SQL, templated report

## Documentation

**Tutorial**:
A guided lesson that takes a reader who is new to dbFlux from start to finish through one topic with the sample project. Every step says what the reader should see.
_Avoid_: walkthrough, demo

**Guide**:
A short how-to for one task, for a reader who already has a project and knows what they want to do.
_Avoid_: tutorial, how-to page

**Reference page**:
A page to look something up: a complete list, or the rules dbFlux follows. It explains no task; guides link to it.
_Avoid_: guide, manual

## Testing

**Command coverage**:
The matrix of every dbFlux command by every connection mode it is offered in. Each cell needs at least one automated test, including a test that a command not supported in a mode is refused.
_Avoid_: test coverage (line coverage is a different thing)

**Test level**:
How much of the real world a test needs. **A**: dbFlux's own code alone, checking what a command would hand to a script. **B**: a script run against fakes that stand in for the database client or rest_compile. **C**: a script run against a real database and a real rest_compile. A cell of the command coverage is tested at the cheapest level that can show it is right.
_Avoid_: unit / integration / e2e test

**Fake rest_compile**:
A stand-in for rest_compile that answers like the real one as described in the client contract, so level B tests can run without a database. Level C is what proves the fake still matches reality.
_Avoid_: mock server, stub API

**Environment snapshot**:
The recorded script and settings that dbFlux hands over for one database command in one connection mode. Level A checks that dbFlux still produces it; levels B and C run the script with it. It is the one place where the three test levels meet.
_Avoid_: env fixture, golden file

**Upload snapshot**:
The recorded SQL file that dbFlux writes to upload a static or plugin file, with the minified versions in it. The environment snapshot of that command only names the file. Level A checks that dbFlux still writes it; level C runs it.
_Avoid_: upload fixture, golden file

**Setup snapshot**:
The recorded setup scripts (users, workspace, install) that dbFlux writes for a new dbFlux project. Level A checks that dbFlux still writes them; level C runs them.
_Avoid_: setup fixture, golden file
