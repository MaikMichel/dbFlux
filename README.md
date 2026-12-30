<p align="center">
  <br />
  <a title="Learn more adbFlux" href="#">
  <img src="./images/dbflux.png" alt="dbFlux Logo" width="150"/>
  </a>
  <h1 align="center">dbFlux<br/><span style="font-size: medium">Easy development flow for Oracle Database and APEX applications</span></h1>

</p>

**[dbFlux](https://github.com/MaikMichel/dbFlux 'Learn more about dbFlux')** is an open-source extension for [Visual Studio Code](https://code.visualstudio.com).

You edit PL/SQL, SQL, JavaScript and CSS as files in a project folder. dbFlux compiles or uploads them, exports APEX applications and runs your utPLSQL tests.

<p align="center">
  <img src="images/screen-rec-vscode-compile-plsql.gif" width="820" alt="A package body is compiled, the Problems panel shows ORA-00904, and after the fix the package compiles">
</p>

> **Upgrading from 5.x?** Read [Upgrading to 6.0.0](https://maikmichel.github.io/dbFlux/migrating/#upgrading-to-600) first.

## Prerequisites

- **SQL*Net connection:** `sqlplus`, and `sql` (SQLcl) for exports
- **REST connection:** `curl`, `jq`, `zip` and `unzip`
- **On Windows:** `bash`, for example from Git for Windows
- an extension for the language PL/SQL, for example [PL/SQL](https://marketplace.visualstudio.com/items?itemName=xyz.plsql-language)

[Install dbFlux](https://maikmichel.github.io/dbFlux/install/) has the details.

## Get started

The tutorial [Your first project](https://maikmichel.github.io/dbFlux/tutorials/first-project/) takes you from an empty folder to a compiled package, with a database in a container. There are [more tutorials](https://maikmichel.github.io/dbFlux/tutorials/) for REST, APEX applications and tests.

## Features

### Initialize project

Enter your connection in a panel, and dbFlux creates the folders and the scripts for the database users. It also works with [dbFlow](https://github.com/MaikMichel/dbFlow) projects. A project can have one schema, three or any number.

[Set up a dbFlux project](https://maikmichel.github.io/dbFlux/guides/dbflux-project/) · [Use a dbFlow project](https://maikmichel.github.io/dbFlux/guides/dbflow-project/) · [Work with many schemas](https://maikmichel.github.io/dbFlux/guides/flex/)

### REST connection mode

Without SQL*Net access, dbFlux works through ORDS and needs no Oracle client.

[Connect over REST](https://maikmichel.github.io/dbFlux/guides/rest-connection/)

### Reset Password

Save your passwords, or let dbFlux ask once per session. **Reset password** corrects a mistyped one.

[Manage passwords](https://maikmichel.github.io/dbFlux/guides/passwords/)

### Compile

`ctrl+alt+b` runs the current file as the user its folder belongs to. Errors appear in the Problems panel. You can also compile whole schemas, or run more files after each compile.

[Compile files and schemas](https://maikmichel.github.io/dbFlux/guides/compile/) · [Run more files after a compile](https://maikmichel.github.io/dbFlux/guides/triggers-and-hooks/)

### Create Objects

Choose a folder and a name, and dbFlux creates the file and fills it from a snippet. You can use your own snippets.

[Create database objects](https://maikmichel.github.io/dbFlux/guides/create-objects/)

### Split and Join Files

Write a table with its constraints and indexes in one file, then let dbFlux split it into one file per object, and join them again.

[Work with table files](https://maikmichel.github.io/dbFlux/guides/tables/)

### Export DB Schema or Object

Get objects that so far exist only in the database into your project, a whole schema or one at a time.

[Export a schema](https://maikmichel.github.io/dbFlux/guides/export-schema/)

### UnitTests

Run the utPLSQL tests of the current package or of whole schemas, and measure code coverage.

[Run tests](https://maikmichel.github.io/dbFlux/guides/tests/)

### Open Package Specification or Body

Switch between specification and body, copy `package.method`, go to a folder, or log the selected variable.

[Move and write faster](https://maikmichel.github.io/dbFlux/guides/editor-helpers/)

### dbStruct - View table structure

A view with the columns of the tables you work with. Copy the columns or drag them into your code.

[See the columns of a table](https://maikmichel.github.io/dbFlux/guides/column-viewer/)

### Export APEX Application

Export an APEX application into your project, one file per page and component, and install it from there.

[Work with APEX applications](https://maikmichel.github.io/dbFlux/guides/apex-applications/)

<a name="upload-to-apex-static-applicatoin-files"></a>

### Upload to APEX Static Application Files

Edit the JavaScript, CSS and images of an application in VS Code. dbFlux uploads them, with minified versions and source maps.

[Edit static application files](https://maikmichel.github.io/dbFlux/guides/static-files/)

### Export APEX Plugins

Export a plugin and its files, edit them and upload them again.

[Develop an APEX plugin](https://maikmichel.github.io/dbFlux/guides/plugins/)

### Export REST Module

Keep each ORDS module in a file of its own and install it from there.

[Export and install REST modules](https://maikmichel.github.io/dbFlux/guides/rest-modules/)

### Using Reports

Turn report templates, for example Word or Excel files, into scripts that install them.

[Upload report templates](https://maikmichel.github.io/dbFlux/guides/reports/)

### Lock and unlock Files

If your team shares a database, mark the files you are working on. dbFlux doesn't compile a file that somebody else has locked. This feature is a preview.

[Lock files](https://maikmichel.github.io/dbFlux/guides/lock-files/)

### Add FeatureSet as SubModule

Add files from another Git repository to your project, and get told about new versions.

[Share code with feature sets](https://maikmichel.github.io/dbFlux/guides/feature-sets/)

### dbFlux Icons

A file icon theme for the folders of the project and for PL/SQL files.

[Use the dbFlux icons](https://maikmichel.github.io/dbFlux/guides/icons/)

### View and configure logging output

See what dbFlux does, and what to do about common errors.

[Solve problems](https://maikmichel.github.io/dbFlux/guides/troubleshooting/)

All settings are in the [settings reference](https://maikmichel.github.io/dbFlux/reference/settings/).

## List of all commands

The [command reference](https://maikmichel.github.io/dbFlux/reference/commands/) also has the ID of each command and tells where it is available.

**Project setup**

| Command | Key |
|---|---|
| Initialize Project structure (dbFlux) | |
| Configure Project structure (dbFlux) | |
| Initialize Project structure (dbFlow) | |
| Configure Project structure (dbFlow) | |
| Show REST Compile Installation Guide | |
| Set Schema Password | |
| Reset password | |
| Enable FlexMode | |
| Add Schema | |
| Add Workspace | |
| Convert Project to dbFlow - Project | |
| Remove dbFlux configuration from workspace | |
| Reload dbFlux | |

**Database code**

| Command | Key |
|---|---|
| Compile current File | `ctrl+alt+b` |
| Compile selected Schemas | `shift+alt+b` |
| Run SQL+ | |
| Run SQLcl | |
| Run trigger for current File | |
| Add Custom Trigger Run | |
| Add .hook file | |
| Create Object | `ctrl+alt+c` |
| Create ObjectType Snippet | |
| Split File | `ctrl+alt+s` |
| Join Files | `ctrl+alt+j` |
| Scan for dependent files | |
| Create TableDDL File | `ctrl+alt+d` |
| Export DB Schema into Folder | |
| Export DB Object (current) | |
| Execute utPLSQL tests | |
| Execute utPLSQL test with current Package | `ctrl+alt+t` |
| Execute utPLSQL code coverage for current Package | `ctrl+alt+shift+t` |
| Open corresponding Spec or Body | `ctrl+alt+o` |
| Write package name.selection to ClipBoard | `ctrl+alt+a` |
| Goto folder | `ctrl+alt+g` |
| Wrap Selection with Logging Method | `ctrl+alt+w ctrl+alt+w` |
| Wrap Selection with Logging Method (below the line) | `ctrl+alt+w ctrl+alt+down` |
| Wrap Selection with Logging Method (above the line) | `ctrl+alt+w ctrl+alt+up` |
| Add Table to Column-Viewer | |
| Add Table to Column-Viewer | `ctrl+shift+t` |
| Add Column-Snippet | |

**APEX and ORDS**

| Command | Key |
|---|---|
| Add APEX Application | |
| Export APEX Application | `ctrl+alt+e` |
| Add APEX static folder | |
| Export Static Application Files | |
| Export Static Application File (current) | |
| Remove Static Application File (current) | |
| Add APEX Plugin | |
| Export APEX Plugin | |
| Export Plugin Files | |
| Export Plugin File (current) | |
| Add REST Module | |
| Export REST Module | `ctrl+alt+r` |
| Add REPORT type | |

**Team and tools**

| Command | Key |
|---|---|
| Lock current File | |
| Unlock current File | |
| Refresh locked state of files | |
| Add FeatureSet as SubModule | |
| Sync FeatureSet from SubModule | |


# Contributing

How to build dbFlux and run its tests is described in [CONTRIBUTING.md](CONTRIBUTING.md).

# Contributors or Influencers &#x1F64F;&#x2764;

A big thanks to the people that have contributed to this project or my mind
