/**
 * Buy (https://gateway.usebuy.ai) route specs for employee enrichment.
 *
 * Every route here is real and was read from Buy's own catalogue
 * (`GET https://gateway.usebuy.ai/v1/catalog`). Each is an x402 route: the first
 * request answers HTTP 402 with the price, and the caller pays before it is served.
 *
 * The crew enriches employee data in two paid steps:
 *
 *   1. Search — `monid.linkedin.ploid.linkedin-search` finds the people at a
 *      company, filtered by the ICP roles. Billed per result bundle: $0.023 for
 *      1, $0.103 for 5, $0.203 for 10.
 *   2. Enrich — one paid call per person from the search, either
 *      `monid.linkedin.contactout.v1-linkedin-enrich-work-email` (profile plus the
 *      work email, $0.523) or `monid.linkedin.clay.enrichment-person` (profile and
 *      work history, $0.067).
 *
 * `monid.linkedin.apify.harvestapi-linkedin-company-employees` is the ideal
 * single call (company → employees with title filters) but Buy lists it as
 * unavailable, so the crew does not depend on it.
 *
 * The build and parse functions here are pure, so the shapes are tested without a
 * network call. The request bodies match each route's published schema exactly;
 * the responses are read tolerantly, because the catalogue does not publish an
 * output schema.
 */

/** Buy's public gateway host. */
export const BUY_GATEWAY = 'https://gateway.usebuy.ai';

/** The real Buy routes the crew may call. */
export const BUY_ROUTES = {
  /** People search by company, title, location, keywords. $0.023–$0.203 by maxResults. */
  linkedinSearch: `${BUY_GATEWAY}/v1/social/linkedin/tools/ploid-linkedin-search`,
  /** A LinkedIn company profile by URL, slug, or name. $0.023 per call. */
  linkedinCompany: `${BUY_GATEWAY}/v1/social/linkedin/tools/ploid-linkedin-company`,
  /** A person's profile plus work email, from a profile URL. $0.523 per call. */
  contactoutWorkEmail: `${BUY_GATEWAY}/v1/social/linkedin/tools/contactout-v1-linkedin-enrich-work-email`,
  /** A person's profile, title and work history from a URL or email. $0.067 per call. */
  clayPerson: `${BUY_GATEWAY}/v1/social/linkedin/tools/clay-enrichment-person`,
  /**
   * A keyword profile search (services, roles, names). $0.023–$0.203 by maxResults.
   * The fallback search when the company-filtered ploid search is unavailable; the
   * crew then prefers the ICP roles client-side.
   */
  apifyProfileSearch: `${BUY_GATEWAY}/v1/social/linkedin/tools/apify-harvestapi-linkedin-profile-search-by-services`,
  /**
   * A batched profile enricher: up to 10 profile URLs in one paid call, with
   * discovered emails. $0.023–$0.203 by maxResults. A far cheaper enrich than one
   * paid call per person, and the fallback when ContactOut is unavailable.
   */
  apifyProfileEnricher: `${BUY_GATEWAY}/v1/social/linkedin/tools/apify-dev-fusion-linkedin-profile-scraper`,
  /** Company employees with title filters. Ideal, but Buy lists it as unavailable. */
  companyEmployees: `${BUY_GATEWAY}/v1/social/linkedin/tools/apify-harvestapi-linkedin-company-employees`,
} as const;

/** The `maxResults` values any Buy search route accepts, with their USD prices. */
export const SEARCH_TIERS: ReadonlyArray<{ maxResults: number; usd: string }> = [
  { maxResults: 1, usd: '0.023' },
  { maxResults: 5, usd: '0.103' },
  { maxResults: 10, usd: '0.203' },
];

/** The closest tier at or above `wanted`, so the price always covers the ask. */
export function searchTier(wanted: number): { maxResults: number; usd: string } {
  return SEARCH_TIERS.find((t) => wanted <= t.maxResults) ?? SEARCH_TIERS[SEARCH_TIERS.length - 1]!;
}

/**
 * The exact per-call price of an enrich route, for the payment cap.
 * A per-call route (ContactOut, Clay) is flat; a batched route (Apify) is priced
 * by its result bundle, so its price follows the batch size.
 */
export function enrichPriceUsd(route: string, batchSize = 1): string {
  if (route === BUY_ROUTES.clayPerson) return '0.067';
  if (route === BUY_ROUTES.apifyProfileEnricher) return searchTier(batchSize).usd;
  return '0.523';
}

/** The most profiles a batched enrich route accepts in one paid call. */
export function enrichBatchSize(route: string): number {
  return route === BUY_ROUTES.apifyProfileEnricher ? searchTier(10).maxResults : 1;
}

/**
 * The underlying vendor that serves a Buy route, for the run log and the
 * evidence row. Buy's route ids carry it (`ploid-…`, `contactout-…`, `clay-…`,
 * `apify-…`), so a step can name which vendor answered it — important when a
 * fallback route runs instead of the primary one.
 */
export function routeVendor(route: string): string {
  const known: Array<[string, string]> = [
    [BUY_ROUTES.linkedinSearch, 'ploid'],
    [BUY_ROUTES.linkedinCompany, 'ploid'],
    [BUY_ROUTES.contactoutWorkEmail, 'contactout'],
    [BUY_ROUTES.clayPerson, 'clay'],
    [BUY_ROUTES.apifyProfileSearch, 'apify'],
    [BUY_ROUTES.apifyProfileEnricher, 'apify'],
    [BUY_ROUTES.companyEmployees, 'apify'],
  ];
  for (const [url, vendor] of known) if (route === url) return vendor;
  const last = route.split('/').filter(Boolean).pop() ?? route;
  return last.split('-')[0] || 'vendor';
}

// ── Request builders (pure) ───────────────────────────────────────────────────

/**
 * The request body for `ploid-linkedin-search`.
 * Schema: `{ body: { filters: { currentCompany, title, location, keywords } }, maxResults }`.
 */
export function linkedinSearchBody(
  company: string,
  roles: string[],
  maxResults: number,
): { body: { filters: Record<string, unknown> }; maxResults: number } {
  const filters: Record<string, unknown> = { currentCompany: [company] };
  if (roles.length > 0) filters.title = roles;
  return { body: { filters }, maxResults: searchTier(maxResults).maxResults };
}

/** The request body for the ContactOut work-email route. */
export function contactoutQuery(profileUrl: string, profileOnly = false): { queryParams: Record<string, unknown> } {
  const queryParams: Record<string, unknown> = { profile: profileUrl };
  if (profileOnly) queryParams.profile_only = true;
  return { queryParams };
}

/** The request body for the Clay person route. Accepts a LinkedIn URL or an email. */
export function clayPersonBody(urlOrEmail: string): { body: Record<string, unknown> } {
  return urlOrEmail.includes('@')
    ? { body: { Email: urlOrEmail } }
    : { body: { 'Professional Profile URL': urlOrEmail } };
}

/** The request body for the LinkedIn company route: resolve a company by name. */
export function linkedinCompanyQuery(company: string): { queryParams: Record<string, unknown> } {
  return { queryParams: { search: company } };
}

/**
 * The request body for the Apify profile search — the fallback when the
 * company-filtered ploid search is unavailable. Schema:
 * `{ body: { search, locations? }, maxResults }`. `search` is free text
 * (role and/or company), so the caller keeps the ICP roles in the query and
 * prefers the company match client-side.
 */
export function apifyProfileSearchBody(
  query: string,
  maxResults: number,
  location?: string,
): { body: { search: string; locations?: string[] }; maxResults: number } {
  const body: { search: string; locations?: string[] } = { search: query.slice(0, 300) };
  if (location) body.locations = [location];
  return { body, maxResults: searchTier(maxResults).maxResults };
}

/**
 * The request body for the Apify batched profile enricher — the fallback when
 * ContactOut is unavailable, and far cheaper: up to 10 profile URLs in one paid
 * call. Schema: `{ body: { profileUrls: string[] }, maxResults }`.
 */
export function apifyProfileEnricherBody(
  profileUrls: string[],
): { body: { profileUrls: string[] }; maxResults: number } {
  return { body: { profileUrls }, maxResults: searchTier(profileUrls.length).maxResults };
}

// ── Response parsers (pure, tolerant) ─────────────────────────────────────────

/** A person read from a Buy search or enrich response. */
export interface BuyPerson {
  name: string;
  title: string;
  linkedinUrl?: string;
  company?: string;
  location?: string;
  email?: string;
}

/** Read a field case-insensitively from a row, taking the first non-empty value. */
function pick(row: Record<string, unknown>, keys: string[]): string | undefined {
  const lower = new Map(Object.keys(row).map((k) => [k.toLowerCase(), k]));
  for (const key of keys) {
    const actual = lower.get(key.toLowerCase());
    if (actual === undefined) continue;
    const value = row[actual];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return undefined;
}

/** Read a possibly nested company name (`company.name` or `company`). */
function pickCompany(row: Record<string, unknown>): string | undefined {
  const flat = pick(row, ['company', 'companyName', 'company_name', 'organization', 'currentCompany']);
  if (flat) return flat;
  const nested = row.company;
  if (nested && typeof nested === 'object') {
    return pick(nested as Record<string, unknown>, ['name', 'companyName']);
  }
  return undefined;
}

/** Read an email, including from an `emails: [{ value | email }]` array. */
function pickEmail(row: Record<string, unknown>): string | undefined {
  const direct = pick(row, ['email', 'work_email', 'workEmail', 'emailAddress', 'value']);
  if (direct && direct.includes('@')) return direct;
  const list = row.emails ?? row.contactEmails ?? row.contacts;
  if (Array.isArray(list)) {
    for (const item of list) {
      if (typeof item === 'string' && item.includes('@')) return item;
      if (item && typeof item === 'object') {
        const email = pick(item as Record<string, unknown>, ['value', 'email', 'address']);
        if (email && email.includes('@')) return email;
      }
    }
  }
  return undefined;
}

const NAME_KEYS = ['name', 'fullName', 'full_name', 'full name', 'displayName', 'profileName'];
const TITLE_KEYS = ['title', 'headline', 'occupation', 'position', 'jobTitle', 'job_title'];
const URL_KEYS = ['linkedinUrl', 'linkedin_url', 'profileUrl', 'profile_url', 'url', 'profile', 'publicProfileUrl', 'linkedin'];

/** The first array of objects, searched depth-first through common wrappers. */
function firstObjectArray(value: unknown, depth = 0): Record<string, unknown>[] | undefined {
  if (depth > 5 || value === null || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) {
    if (value.length === 0) return undefined;
    if (value.every((v) => v && typeof v === 'object' && !Array.isArray(v))) {
      return value as Record<string, unknown>[];
    }
    return undefined;
  }
  const obj = value as Record<string, unknown>;
  const preferred = ['results', 'items', 'people', 'profiles', 'data', 'employees', 'contacts', 'matches', 'hits'];
  for (const key of preferred) {
    const found = firstObjectArray(obj[key], depth + 1);
    if (found) return found;
  }
  for (const v of Object.values(obj)) {
    const found = firstObjectArray(v, depth + 1);
    if (found) return found;
  }
  return undefined;
}

/** True when an object looks like a single person (has a name and a URL or title). */
function looksLikePerson(obj: Record<string, unknown>): boolean {
  return Boolean(pick(obj, NAME_KEYS) && (pick(obj, URL_KEYS) ?? pick(obj, TITLE_KEYS)));
}

/** Map one raw row to a `BuyPerson`. */
export function toBuyPerson(raw: Record<string, unknown>): BuyPerson {
  const url = pick(raw, URL_KEYS);
  const company = pickCompany(raw);
  const location = pick(raw, ['location', 'geoLocation', 'region', 'country']);
  const email = pickEmail(raw);
  return {
    name: pick(raw, NAME_KEYS) ?? 'unknown',
    title: pick(raw, TITLE_KEYS) ?? '',
    ...(url ? { linkedinUrl: url } : {}),
    ...(company ? { company } : {}),
    ...(location ? { location } : {}),
    ...(email ? { email } : {}),
  };
}

/** Read the people out of a search response body. Never throws on a shape it does not know. */
export function parsePeopleSearch(body?: string): BuyPerson[] {
  if (!body) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  const rows = firstObjectArray(parsed);
  if (rows) return rows.map(toBuyPerson);
  if (parsed && typeof parsed === 'object' && looksLikePerson(parsed as Record<string, unknown>)) {
    return [toBuyPerson(parsed as Record<string, unknown>)];
  }
  return [];
}

/** Read one enriched person (profile plus email) from an enrich response body. */
export function parseEnrichedPerson(body?: string): BuyPerson | undefined {
  if (!body) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (Array.isArray(parsed)) {
    const first = parsed.find((v) => v && typeof v === 'object');
    return first ? toBuyPerson(first as Record<string, unknown>) : undefined;
  }
  if (parsed && typeof parsed === 'object') {
    const rows = firstObjectArray(parsed, 0);
    // A single object with a name/email is the profile itself; an array is a list.
    if (looksLikePerson(parsed as Record<string, unknown>) || pickEmail(parsed as Record<string, unknown>)) {
      return toBuyPerson(parsed as Record<string, unknown>);
    }
    if (rows && rows[0]) return toBuyPerson(rows[0]);
  }
  return undefined;
}

/**
 * Read every enriched person out of a batched enrich response body (the Apify
 * profile enricher returns a list). Tolerant: an unknown shape yields an empty
 * list, never an error.
 */
export function parseEnrichedPeople(body?: string): BuyPerson[] {
  if (!body) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  const rows = firstObjectArray(parsed);
  if (rows) return rows.map(toBuyPerson);
  if (parsed && typeof parsed === 'object' && looksLikePerson(parsed as Record<string, unknown>)) {
    return [toBuyPerson(parsed as Record<string, unknown>)];
  }
  return [];
}
