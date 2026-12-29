# Upload report templates

Some report templates, for example Word or Excel files, are stored in a table of your application. dbFlux writes a script that contains the file, so that you can install the template like any other database code.

## Add a report type

A report type is a folder with a script template that all its files share.

1. Run **dbFlux: Add REPORT type** and enter a name, for example `invoices`.
2. dbFlux creates `reports/invoices/template.sql` and opens it.
3. Replace the example with a PL/SQL block that stores the file. Two variables are filled for you:

    | Variable | Contains |
    |---|---|
    | `l_bin` | the content of the file, as a `blob` |
    | `l_file_name` | the name of the file |

For example, with a table `report_templates` of your own:

```sql
  begin
    update report_templates
       set content = l_bin
     where file_name = l_file_name;

    if sql%rowcount = 0 then
      insert into report_templates (file_name, content)
      values (l_file_name, l_bin);
    end if;
  end;
```

The script commits at the end.

## Create the script for a file

1. Put the file into the folder of its report type, for example `reports/invoices/invoice.docx`.
2. Click it in the Explorer and press ++ctrl+alt+b++. It doesn't matter that VS Code can't show the file.
3. Enter the name of the script, or keep the suggested one.
4. Choose the folder for it below `db/<schema>`. If you press ++escape++, the script stays next to the file.

dbFlux opens the script. Nothing is uploaded yet.

## Upload the file

Press ++ctrl+alt+b++ in the script. After you change the report file, create the script again.
