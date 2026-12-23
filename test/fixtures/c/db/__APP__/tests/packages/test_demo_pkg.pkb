create or replace package body test_demo_pkg is
  procedure run_runs is
  begin
    demo_pkg.run;
    ut.expect(1).to_equal(1);
  end run_runs;
end test_demo_pkg;
/
