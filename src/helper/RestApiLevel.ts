// The lowest rest_compile api_level dbFlux accepts for every REST call; any higher level is accepted
// (dbFlow, scripts/setup/rest_compile/readme.md, "Client contract").
export const MIN_REST_API_LEVEL = 4;

// The oldest dbFlow release that provides MIN_REST_API_LEVEL, as its tag is named: raise both together.
export const MIN_REST_API_DBFLOW_RELEASE = "4.0.0";
