# Develop an APEX plugin

Create the plugin in the APEX Builder first. dbFlux then exports it and uploads its files.

## Add a plugin

The application of the plugin needs a folder in `apex`; if it has none, [add the application](apex-applications.md#add-an-application).

1. Run **dbFlux: Add APEX Plugin** and choose the application.
2. Enter the internal name of the plugin as it is in APEX, for example `COM.EXAMPLE.HELLO`.
3. dbFlux creates `plugin/f100/COM.EXAMPLE.HELLO/src` with `js`, `css` and `img`. In a FLEX project, the schema and the workspace come before `f100`.
4. dbFlux offers to create `apexplugin.json`, a file that describes the plugin if you publish it. Choose **No** if you don't.

## Export the plugin

Run **dbFlux: Export APEX Plugin** and choose the plugin. Its definition is then in `plugin/f100/COM.EXAMPLE.HELLO/com_example_hello.sql`. Over SQL*Net, this needs SQLcl: `sql` on your `PATH`.

## Upload a file

Open a file below `src` and press ++ctrl+alt+b++. This works like it does for [static files](static-files.md#upload-a-file), with minified versions and source maps. Refer to the file with `#PLUGIN_FILES#`, for example `#PLUGIN_FILES#js/hello#MIN#.js`.

## Get files from APEX

- **All files:** run **dbFlux: Export Plugin Files** and choose the plugin.
- **One file:** open it and run **dbFlux: Export Plugin File (current)**.

Files of the same name are overwritten.
