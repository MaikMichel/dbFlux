# Edit static application files

Keep the JavaScript, CSS, images and other files of an application in `static/f<id>/src`, or in a FLEX project in `static/<schema>/<workspace>/f<id>/src`. If the folder doesn't exist yet, run **dbFlux: Add APEX static folder** and enter the ID of the application.

## Upload a file

Open the file and press ++ctrl+alt+b++. The path below `src` is the name of the file in APEX: `src/js/todo.js` becomes `js/todo.js`.

![The terminal: todo.js, todo.min.js and todo.js.map are uploaded](../images/apex/upload.png)

The last line shows how to refer to the file in APEX, for example `#APP_FILES#js/todo#MIN#.js`.

For an image or another file that VS Code can't show as text, click it in the Explorer and press ++ctrl+alt+b++.

## Minified files and source maps

dbFlux also uploads a minified version of each JavaScript and CSS file, and a source map for JavaScript. With `#MIN#` in the reference, APEX loads the minified version, and your original file when you debug.

If the JavaScript file has a syntax error, dbFlux shows it and uploads nothing.

To upload only your file:

```json
"dbFlux.javaScriptModification.createAndUploadJavascriptMinifiedVersion": false,
"dbFlux.cssModification.createAndUploadCSSMinifiedVersion": false
```

Then leave `#MIN#` out of the reference.

## Get files from APEX

- **All files:** run **dbFlux: Export Static Application Files** and choose the application.
- **One file:** open it and run **dbFlux: Export Static Application File (current)**.

Files of the same name are overwritten. Files that exist only in your project stay.

## Remove a file

Open the file and run **dbFlux: Remove Static Application File (current)**. dbFlux removes it from the application, together with its minified version and its source map. The file in your project stays; delete it yourself.

## Settings

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.javaScriptModification.createAndUploadJavascriptMinifiedVersion` | `true` | also uploads `<name>.min.js` |
| `dbFlux.javaScriptModification.createAndUploadJavascriptSourceMap` | `true` | also uploads `<name>.js.map`, only together with the minified version |
| `dbFlux.cssModification.createAndUploadCSSMinifiedVersion` | `true` | also uploads `<name>.min.css` |
