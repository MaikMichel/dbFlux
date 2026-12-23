-- level C fixture: this body must not compile (PLS-00103 at line 5)
create or replace package body demo_broken_pkg is
  procedure run is
  begin
    null
  end run;
end demo_broken_pkg;
/
