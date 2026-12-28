create table tasks (
  id     number generated always as identity primary key,
  title  varchar2(200 char) not null,
  done   varchar2(1 char) default 'N' not null
);
