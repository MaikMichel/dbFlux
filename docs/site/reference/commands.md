# Commands

All commands are in the Command Palette (++ctrl+shift+p++, on macOS ++cmd+shift+p++) in the category **dbFlux**. Unless noted otherwise, they need a configured project. The IDs are for your own shortcuts in `keybindings.json`.

The commands that exist only as buttons or menu items of a view are not listed here.

## Project setup

| Command | Key | Notes | ID |
|---|---|---|---|
| [Initialize Project structure (dbFlux)](../guides/dbflux-project.md#start-a-new-project) | | only in a folder without a configuration | `dbFlux.initializeProject` |
| [Configure Project structure (dbFlux)](../guides/dbflux-project.md#change-the-configuration) | | dbFlux projects | `dbFlux.configureProject` |
| [Initialize Project structure (dbFlow)](../guides/dbflow-project.md#start-a-new-project) | | only in a folder without a configuration | `dbFlux.initialize.dbFlow.Project` |
| [Configure Project structure (dbFlow)](../guides/dbflow-project.md#change-the-configuration) | | dbFlow projects | `dbFlux.configure.dbFlow.Project` |
| [Show REST Compile Installation Guide](../guides/rest-connection.md#install-rest_compile) | | in every folder | `dbFlux.showRESTCompileGuide` |
| [Set Schema Password](../guides/passwords.md#give-a-schema-its-own-password) | | not in `SingleSchema` | `dbFlux.setSchemaPassword` |
| [Reset password](../guides/passwords.md#correct-a-mistyped-password) | | | `dbFlux.resetPassword` |
| [Enable FlexMode](../guides/flex.md#change-an-existing-project-to-flexschema) | | not in `FlexSchema`, not over REST | `dbFlux.enableFlexMode` |
| [Add Schema](../guides/flex.md#add-a-schema) | | only in `FlexSchema` | `dbFlux.addSchema` |
| [Add Workspace](../guides/flex.md#add-a-workspace) | | only in `FlexSchema` | `dbFlux.addWorkspace` |
| [Convert Project to dbFlow - Project](../guides/dbflow-project.md#turn-a-dbflux-project-into-a-dbflow-project) | | dbFlux projects, not over REST | `dbFlux.convert.to.dbFlow` |
| [Remove dbFlux configuration from workspace](../guides/dbflux-project.md#remove-the-configuration) | | dbFlux projects | `dbFlux.removeConfiguration` |
| [Reload dbFlux](../guides/troubleshooting.md#a-change-has-no-effect) | | | `dbFlux.reloadExtension` |

## Database code

| Command | Key | Notes | ID |
|---|---|---|---|
| [Compile current File](../guides/compile.md) | ++ctrl+alt+b++ | files in `db/_setup` not over REST | `dbFlux.compileFile` |
| [Compile selected Schemas](../guides/compile.md#compile-whole-schemas) | ++shift+alt+b++ | | `dbFlux.compileSchemas` |
| Run SQL+ | | not over REST | `dbFlux.run.SQLplus` |
| Run SQLcl | | not over REST | `dbFlux.run.SQLcl` |
| [Run trigger for current File](../guides/triggers-and-hooks.md#run-only-the-triggers) | | not over REST | `dbFlux.runTriggerForCurrentFile` |
| [Add Custom Trigger Run](../guides/triggers-and-hooks.md) | | not over REST | `dbFlux.addCustomTriggerRun` |
| [Add .hook file](../guides/triggers-and-hooks.md#add-a-hook-for-dbflow) | | | `dbFlux.addHookFile` |
| [Create Object](../guides/create-objects.md) | ++ctrl+alt+c++ | | `dbFlux.createObjectWizard` |
| [Create ObjectType Snippet](../guides/create-objects.md#change-what-new-files-contain) | | | `dbFlux.createObjectTypeSnippet` |
| [Split File](../guides/tables.md#split-a-table-file) | ++ctrl+alt+s++ | | `dbFlux.splitToFiles` |
| [Join Files](../guides/tables.md#join-the-parts-again) | ++ctrl+alt+j++ | | `dbFlux.joinFiles` |
| [Scan for dependent files](../guides/tables.md#find-the-files-of-a-table) | | files in `tables` | `dbFlux.reverseBuildFromFiles` |
| [Create TableDDL File](../guides/tables.md#change-an-existing-table) | ++ctrl+alt+d++ | | `dbFlux.createTableDDL` |
| [Export DB Schema into Folder](../guides/export-schema.md) | | | `dbFlux.exportSchema` |
| [Export DB Object (current)](../guides/export-schema.md#export-one-object) | | files in `db` | `dbFlux.exportObject` |
| [Execute utPLSQL tests](../guides/tests.md#run-all-tests) | | not over REST | `dbFlux.executeTests` |
| [Execute utPLSQL test with current Package](../guides/tests.md#run-the-current-package) | ++ctrl+alt+t++ | files in `tests/packages`, not over REST | `dbFlux.executeTestPackage` |
| [Execute utPLSQL code coverage for current Package](../guides/tests.md#measure-code-coverage) | ++ctrl+alt+shift+t++ | files in `tests/packages`, not over REST | `dbFlux.executeTestPackageWithCodeCoverage` |
| [Open corresponding Spec or Body](../guides/editor-helpers.md#switch-between-specification-and-body) | ++ctrl+alt+o++ | packages, types and tables | `dbFlux.openSpecOrBody` |
| [Write package name.selection to ClipBoard](../guides/editor-helpers.md#copy-a-name-with-its-package) | ++ctrl+alt+a++ | packages, types and tables | `dbFlux.copySelectionWithFilenameToClipBoard` |
| [Goto folder](../guides/editor-helpers.md#go-to-a-folder) | ++ctrl+alt+g++ | | `dbFlux.gotoToFolder` |
| [Wrap Selection with Logging Method](../guides/editor-helpers.md#log-a-variable) | ++ctrl+alt+w++ ++ctrl+alt+w++ | replaces the selection; in every folder | `dbFlux.wrapLogSelection` |
| [Wrap Selection with Logging Method (below the line)](../guides/editor-helpers.md#log-a-variable) | ++ctrl+alt+w++ ++ctrl+alt+down++ | in every folder | `dbFlux.wrapLogSelection.down` |
| [Wrap Selection with Logging Method (above the line)](../guides/editor-helpers.md#log-a-variable) | ++ctrl+alt+w++ ++ctrl+alt+up++ | in every folder | `dbFlux.wrapLogSelection.up` |
| [Add Table to Column-Viewer](../guides/column-viewer.md#add-a-table) | | choose from a list | `dbflux.showTableDetails.treeview.add_item` |
| [Add Table to Column-Viewer](../guides/column-viewer.md#add-a-table) | ++ctrl+shift+t++ | the open file or the selection | `dbflux.showTableDetails.treeview.add_item_context` |
| [Add Column-Snippet](../guides/column-viewer.md#insert-columns-with-a-snippet) | | | `dbflux.showTableDetails.addColumnSnippet` |

## APEX and ORDS

| Command | Key | Notes | ID |
|---|---|---|---|
| [Add APEX Application](../guides/apex-applications.md#add-an-application) | | | `dbFlux.addAPP` |
| [Export APEX Application](../guides/apex-applications.md#export-an-application) | ++ctrl+alt+e++ | | `dbFlux.exportAPEX` |
| [Add APEX static folder](../guides/static-files.md) | | | `dbFlux.addStaticFolder` |
| [Export Static Application Files](../guides/static-files.md#get-files-from-apex) | | | `dbFlux.exportStaticFiles` |
| [Export Static Application File (current)](../guides/static-files.md#get-files-from-apex) | | files in `static` | `dbFlux.exportCurrentStaticFile` |
| [Remove Static Application File (current)](../guides/static-files.md#remove-a-file) | | files in `static` | `dbFlux.removeCurrentStaticFile` |
| [Add APEX Plugin](../guides/plugins.md#add-a-plugin) | | | `dbFlux.addAPP.plugin` |
| [Export APEX Plugin](../guides/plugins.md#export-the-plugin) | | | `dbFlux.exportAPEX.plugin` |
| [Export Plugin Files](../guides/plugins.md#get-files-from-apex) | | | `dbFlux.exportPluginFiles` |
| [Export Plugin File (current)](../guides/plugins.md#get-files-from-apex) | | files in `plugin` | `dbFlux.exportCurrentPluginFile` |
| [Add REST Module](../guides/rest-modules.md#add-a-module) | | | `dbFlux.addREST` |
| [Export REST Module](../guides/rest-modules.md#export-a-module) | ++ctrl+alt+r++ | | `dbFlux.exportREST` |
| [Add REPORT type](../guides/reports.md#add-a-report-type) | | | `dbFlux.addReportFolder` |

## Team and tools

| Command | Key | Notes | ID |
|---|---|---|---|
| [Lock current File](../guides/lock-files.md#lock-and-unlock-a-file) | | files in `db` and `static`, with dbLock turned on | `dbFlux.lockCurrentFile` |
| [Unlock current File](../guides/lock-files.md#lock-and-unlock-a-file) | | with dbLock turned on | `dbFlux.unlockCurrentFile` |
| [Refresh locked state of files](../guides/lock-files.md#see-all-locked-files) | | with dbLock turned on | `dbFlux.refreshLockedFiles` |
| [Add FeatureSet as SubModule](../guides/feature-sets.md#add-a-feature-set) | | | `dbFlux.addFeatureSet` |
| [Sync FeatureSet from SubModule](../guides/feature-sets.md#update-a-feature-set) | | | `dbFlux.syncFeatureSet` |
