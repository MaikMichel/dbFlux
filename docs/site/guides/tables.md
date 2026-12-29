# Work with table files

A table, its constraints and its indexes live in separate files. While you design the table, you can write them all in the table file and let dbFlux distribute them.

## Split a table file

Start each part with a line that names its file, relative to the schema folder:

```sql
create table projects (
  id   number generated always as identity,
  name varchar2(100 char) not null
);

-- File: constraints/primaries/projects_pk.sql
alter table projects add constraint projects_pk primary key (id);

-- File: indexes/defaults/projects_name_i.sql
create index projects_name_i on projects (name);
```

Save the file, then press ++ctrl+alt+s++ or run **dbFlux: Split File**. dbFlux writes each part into its file and leaves only the `-- File:` lines in the table file. Files that already exist are overwritten.

## Join the parts again

Press ++ctrl+alt+j++ in the table file. dbFlux puts the content of each file below its `-- File:` line. Change what you need, save and split again.

## Find the files of a table

The table file has no `-- File:` lines yet? Open it and run **dbFlux: Scan for dependent files**. dbFlux adds a line for each constraint, index and trigger that belongs to the table. It finds only files with the name of the table in their own name.

## Add constraints and indexes with a snippet

Type the prefix in a table file. Each snippet starts with the right `-- File:` line.

| Prefix | Adds |
|---|---|
| `dbf.tbl.con.pk` | a primary key |
| `dbf.tbl.con.fk` | a foreign key |
| `dbf.tbl.con.uk` | a unique key |
| `dbf.tbl.con.cc` | a check constraint |
| `dbf.tbl.idx.pk` | the unique index of a primary key |
| `dbf.tbl.idx.uk` | a unique index |
| `dbf.tbl.idx.df` | an index that is not unique |
| `dbf.tbl.trg.biu` | a trigger before insert or update |

## Change an existing table

The table file describes the table as a new installation creates it. To change a table that already exists, you also need a file with the `alter table` statements:

1. Change the table file and save it, but don't stage it in git yet.
2. Press ++ctrl+alt+d++ or run **dbFlux: Create TableDDL File**, and choose the table.
3. dbFlux creates `tables/tables_ddl/projects.1.sql` with the changed lines as a comment. The number goes up with each file.

```sql
/**
  modified lines in projects.sql
    +  due   date,
**/
```

Write the statement below the comment, here `alter table projects add due date;`, and compile the file. ++ctrl+alt+o++ switches between the table file and its newest `tables_ddl` file.
