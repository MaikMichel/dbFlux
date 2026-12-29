# Manage passwords

You can save a password, or let dbFlux ask for it. This page is about SQL*Net; the credentials for REST are in [Connect over REST](rest-connection.md).

## Where passwords are kept

| Password | dbFlux project | dbFlow project |
|---|---|---|
| App user | in the secret storage of VS Code | in `apply.env` |
| Admin user | not saved | in `apply.env` |
| A single schema | in the secret storage of VS Code | in the secret storage of VS Code |
| One you typed when dbFlux asked | until you close the window | until you close the window |

Save the password of the app user in the configuration panel, in a dbFlow project also that of the admin user. A field you leave empty keeps the saved password.

## Correct a mistyped password

If you get `ORA-01017`, run **dbFlux: Reset password**. dbFlux forgets the passwords you typed and asks again. Saved passwords stay, correct them in the panel.

## Give a schema its own password

In `MultiSchema` and `FlexSchema` projects, dbFlux connects to a schema through the app user as proxy: `app_user[hr]`. If your database doesn't allow that, save the password of the schema, and dbFlux connects as `hr`:

1. Run **dbFlux: Set Schema Password**.
2. Choose the schema folder and enter the password.

To delete the password, run the command again and leave the field empty.

!!! note
    Pressing ++esc++ at the password deletes a saved one too.

## Use an environment variable

In a dbFlow project, `apply.env` can refer to a variable:

```bash
DB_APP_PWD=${CI_SECRET}
```

The panel leaves such a line as it is, unless you enter a new password.

## Write a password into apply.env by hand

The panel writes passwords encoded: `DB_APP_PWD="!<base64>"`. This hides them from a quick look, it doesn't protect them. You can also write them as they are. Then put a password with special characters in single quotes, as in any bash script. One that starts with `!` has to be encoded.

## Characters that don't work

- `"`: dbFlux refuses the password with a message.
- `°`: breaks custom triggers, tests and **dbFlux: Compile selected Schemas**.
