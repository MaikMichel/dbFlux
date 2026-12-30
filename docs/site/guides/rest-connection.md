# Connect over REST

If you can't reach the database over SQL*Net, dbFlux can work through ORDS, for example with a workspace on oracleapex.com. It then needs no Oracle client, but a package in the database: rest_compile from dbFlow 4.0.0 or newer.

REST projects are always `SingleSchema`: everything runs in the schema rest_compile is installed in.

To see it step by step, follow the tutorial [A project over REST](../tutorials/rest.md).

## Install rest_compile

1. Install the [programs for REST](../install.md), such as `curl`.
2. Make the schema available over REST, if it isn't yet: run `begin ords.enable_schema; commit; end;` in **SQL Workshop > SQL Commands**.
3. Run **dbFlux: Show REST Compile Installation Guide** and follow its steps. You run one script in SQL Workshop.
4. In the results of the script, choose **Detail**, click **Go** and copy the values from the end of the page.

!!! warning
    `REST_CLIENT_TOKEN` is printed only once. If you lose it, run `exec rest_compile.rotate_client_token` in SQL Workshop to get a new one.

To upgrade, run the current script again. The token stays, but the table `rest_compile_logs` is emptied.

## Configure the project

Set **Connection Mode** to `REST` in the panel of your project and enter the values:

| Printed value | Field in a dbFlux project | Field in a dbFlow project |
|---|---|---|
| `REST_SQL_URL` | REST SQL URL | REST URL Prefix and ORDS Alias |
| `REST_OAUTH_TOKEN_URL` | OAuth Token URL | made from the same two fields |
| `REST_OAUTH_BASIC_B64` | OAuth Basic B64 | OAuth Basic B64 |
| `REST_CLIENT_TOKEN` | Client Token | Client Token |

Also enter the schema and the workspace.

In `https://example.com/ords/hr/dbflow/deploy`, the prefix is `https://example.com/ords` and the alias is `hr`. The alias is not the name of the workspace.

In a dbFlux project, **Test Connection** shows whether the values work.

## Connect without OAuth

If you can't create an OAuth client, install `install_no_oauth.sql` instead of `install.sql` and uncheck **Use OAuth** in the panel. The client token is then the only protection, so use OAuth where you can.

## Use a proxy or http

- **Proxy:** enter it in the field **Proxy**, for example `http://proxy:8080`.
- **`http://`:** dbFlux refuses such URLs, because they send your credentials unencrypted. For a database on your own computer, check **Allow http://**.

## Keep the credentials out of the project

The environment variables `REST_CLIENT_TOKEN`, `REST_OAUTH_BASIC_B64` and `REST_ALLOW_HTTP` win over the saved values. The panel doesn't show them. Start VS Code from a shell that has them set.

## What doesn't work over REST

- [running tests](tests.md) and measuring code coverage
- [custom triggers](triggers-and-hooks.md)
- files in `db/_setup`, because they need the admin user
- **dbFlux: Run SQL+** and **dbFlux: Run SQLcl**
- **dbFlux: Enable FlexMode** and **dbFlux: Convert Project to dbFlow - Project**

## Settings

All values are seconds. Raise them if a slow connection or a large export is cut off.

| Setting | Default | Effect |
|---|---|---|
| `dbFlux.restCompile.connectTimeout` | `10` | how long dbFlux waits for the connection |
| `dbFlux.restCompile.tokenMaxTime` | `30` | the longest time for the OAuth login |
| `dbFlux.restCompile.compileMaxTime` | `120` | the longest time for a compile |
| `dbFlux.restCompile.exportMaxTime` | `600` | the longest time for an export |

More about the server side is in dbFlow's guide [REST mode](https://github.com/MaikMichel/dbFlow/blob/develop/docs/rest-mode.md).
