create or replace package test_demo_pkg is
  --%suite(dbFlux level C fixture)

  --%test(demo_pkg.run runs)
  procedure run_runs;
end test_demo_pkg;
/
