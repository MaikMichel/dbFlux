# Export and install REST modules

dbFlux keeps each module of Oracle REST Data Services (ORDS) in a file of its own. Over SQL*Net, exports need SQLcl: `sql` on your `PATH`.

## Add a module

Run **dbFlux: Add REST Module** and enter the name of the module as it is in ORDS. dbFlux creates the folder `rest/modules/<module>`. In a FLEX project, you first choose the schema, and the folder is `rest/<schema>/modules/<module>`.

## Export a module

Press ++ctrl+alt+r++ or run **dbFlux: Export REST Module**, and choose the module. `rest/modules/*` exports every module that has a folder.

The definition is then in `rest/modules/<module>/<module>.module.sql`: the module with its templates, handlers and parameters.

## Install a module

Open the file and press ++ctrl+alt+b++. The module in the database is replaced by the one in the file. The file also enables the schema for ORDS.
