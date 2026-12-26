// The two REST URLs of a project, in the form the rest_compile install script prints them (dbFlow, "Client
// contract"; setup.sh builds them the same way): <prefix>/<ORDS alias>/dbflow/deploy and
// <prefix>/<ORDS alias>/oauth/token. The prefix is scheme, host and context root, e.g. https://oracleapex.com/ords.

export interface IRestUrls {
  restSqlUrl:        string;
  restOauthTokenUrl: string;
}

// the values the user edits instead of the URLs
export interface IRestUrlInputs {
  restUrlPrefix: string;
  restOrdsAlias: string;
}

// The alias of a project without REST URLs. dbFlow's setup.sh defaults to the same: ORDS maps a schema to its
// lowercase name unless told otherwise.
export function defaultOrdsAlias(appSchema: string): string {
  return appSchema.trim().toLowerCase();
}

export function ordsAliasError(alias: string): string | undefined {
  return /^[^\s/?#]+$/.test(alias.trim()) ? undefined : "The ORDS alias is one part of the URL: no blanks and none of / ? #.";
}

const trimPrefix = (prefix: string) => prefix.trim().replace(/\/+$/, "");

export function buildRestUrls(prefix: string, alias: string): IRestUrls {
  const urlStem = `${trimPrefix(prefix)}/${alias}`;
  return { restSqlUrl: `${urlStem}/dbflow/deploy`, restOauthTokenUrl: `${urlStem}/oauth/token` };
}

// Prefix and ORDS alias of existing URLs, read from the SQL URL, else from the token URL.
// Empty prefix: the URLs do not have the form above. No alias: the token URL was written without one.
export function splitRestUrls(urls: IRestUrls): { prefix: string, alias: string | undefined } {
  const sql = /^(.*[^/])\/([^/]+)\/dbflow\/deploy\/*$/.exec(urls.restSqlUrl);
  if (sql) {
    return { prefix: sql[1], alias: sql[2] };
  }

  const urlStem = /^(.*[^/])\/oauth\/token\/*$/.exec(urls.restOauthTokenUrl)?.[1] ?? "";
  // dbFlux and older dbFlow wizards wrote https://host/ords/oauth/token: a single segment is the context root
  const token = /^(.*:\/\/[^/]+\/.*[^/])\/([^/]+)$/.exec(urlStem);
  return token ? { prefix: token[1], alias: token[2] } : { prefix: urlStem, alias: undefined };
}

// The URLs to store. Existing ones stay exactly as they are, unless the user changed the prefix or the alias
// (`shown`: what the user was offered, `entered`: what came back).
export function resolveRestUrls(existing: IRestUrls, shown: IRestUrlInputs, entered: IRestUrlInputs, usesOauth: boolean): IRestUrls {
  const prefix = trimPrefix(entered.restUrlPrefix);
  if (!prefix) {
    return existing;
  }

  const built = buildRestUrls(prefix, entered.restOrdsAlias);
  if (prefix !== trimPrefix(shown.restUrlPrefix) || entered.restOrdsAlias !== shown.restOrdsAlias) {
    return built;
  }

  // unchanged: only a missing URL is added, the token URL only when it is used
  return {
    restSqlUrl:        existing.restSqlUrl || built.restSqlUrl,
    restOauthTokenUrl: existing.restOauthTokenUrl || (usesOauth ? built.restOauthTokenUrl : ""),
  };
}
