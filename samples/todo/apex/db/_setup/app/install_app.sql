-- application 100 in the workspace todo, whatever ids the export file holds
begin
  apex_application_install.set_workspace('TODO');
  apex_application_install.set_application_id(100);
  apex_application_install.set_schema('TODO');
  apex_application_install.generate_offset;
end;
/
@db/_setup/app/f100.sql
