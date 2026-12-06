/**
 * Choose the people finder.
 *
 * Priority:
 *   1. The vault-paid Buy pipeline (default) — the crew buys employee data from
 *      Buy's real x402 routes with the Agent Vault agent wallet. Search people at
 *      the company, then enrich each with a work email. No vault, no payment, no
 *      data. Set `BUY_PEOPLE=off` to skip it.
 *   2. A direct vendor key (`HUNTER_API_KEY` or `DATA_VENDOR_API_KEY`) — a real
 *      vendor call, no vault. Hunter.io by default; see `vendor.ts`.
 *   3. `MockPeopleFinder` — a deterministic, offline stand-in, marked as mock in the
 *      transcript. Never presented as live.
 *
 * The Buy pipeline also holds a second live route per step (another vendor), so one
 * route being down does not lose the run: an alternative search route, and a
 * cheaper batched enrich route that fills in any person the first enrich missed.
 */
import { optional, number } from '../../lib/env.ts';
import type { AgentVault } from '../../integrations/agentvault/client.ts';
import {
  apifyProfileEnricherBody,
  apifyProfileSearchBody,
  BUY_ROUTES,
  clayPersonBody,
  contactoutQuery,
  enrichBatchSize,
  enrichPriceUsd,
  linkedinSearchBody,
  searchTier,
} from '../../integrations/buy/routes.ts';
import { MockPeopleFinder, vendorFromEnv, type PeopleFinder } from './vendor.ts';
import { VaultPaidPeopleFinder, type VaultDataPurchase, type VaultEnrichStep, type VaultSearchStep } from './vault_data.ts';

export interface FinderOptions {
  /** The live vault session handle from `vaultedLogin`, proof of the signed-in account. */
  sessionHandle?: string;
  /** Called once per paid call, so the cohort report can list what was bought. */
  onPurchase?: (purchase: VaultDataPurchase) => void;
}

/** The paid search route: an explicit one, the legacy names, or Buy's default. */
export function searchRoute(): string {
  return (
    optional('BUY_PEOPLE_SEARCH_ROUTE') ??
    optional('AGENT_VAULT_DATA_ROUTE') ??
    optional('BUY_DATA_ROUTE') ??
    BUY_ROUTES.linkedinSearch
  );
}

/** The paid enrich route, or undefined when enrichment is off. */
export function enrichRoute(): string | undefined {
  if ((optional('BUY_PEOPLE_ENRICH') ?? 'on').toLowerCase() === 'off') return undefined;
  return optional('BUY_PEOPLE_ENRICH_ROUTE') ?? BUY_ROUTES.contactoutWorkEmail;
}

export function peopleFinderFromEnv(vault: AgentVault, options: FinderOptions = {}): PeopleFinder {
  if ((optional('BUY_PEOPLE') ?? 'on').toLowerCase() !== 'off') {
    const enrich = enrichStep();
    const fallbackEnrich = fallbackEnrichStep();
    const fallbackSearch = fallbackSearchStep();
    return new VaultPaidPeopleFinder(vault, {
      search: searchStep(),
      ...(fallbackSearch ? { fallbackSearch } : {}),
      ...(enrich ? { enrich } : {}),
      ...(fallbackEnrich ? { fallbackEnrich } : {}),
      ...(optional('AGENT_VAULT_DATA_TOKEN') ? { token: optional('AGENT_VAULT_DATA_TOKEN')! } : {}),
      sessionHandle: options.sessionHandle ?? '',
      ...(options.onPurchase ? { onPurchase: options.onPurchase } : {}),
    });
  }
  return vendorFromEnv() ?? new MockPeopleFinder();
}

/** Build the paid search step from the environment and the real route tiers. */
export function searchStep(): VaultSearchStep {
  const tier = searchTier(number('BUY_PEOPLE_MAX_RESULTS', 5));
  const route = searchRoute();
  return {
    route,
    maxAmountUsd: optional('AGENT_VAULT_DATA_MAX_USD') ?? tier.usd,
    maxResults: tier.maxResults,
    build: searchBodyFor(route, tier.maxResults),
  };
}

/**
 * The fallback search step — a second vendor, tried only when the first route
 * returns no people or fails. `BUY_PEOPLE_SEARCH_FALLBACK=off` disables it.
 */
export function fallbackSearchStep(): VaultSearchStep | undefined {
  if ((optional('BUY_PEOPLE_SEARCH_FALLBACK') ?? 'on').toLowerCase() === 'off') return undefined;
  const route = optional('BUY_PEOPLE_SEARCH_FALLBACK_ROUTE') ?? BUY_ROUTES.apifyProfileSearch;
  if (route === searchRoute()) return undefined;
  const tier = searchTier(number('BUY_PEOPLE_MAX_RESULTS', 5));
  return {
    route,
    maxAmountUsd: tier.usd,
    maxResults: tier.maxResults,
    build: searchBodyFor(route, tier.maxResults),
    fallback: true,
  };
}

/** Build the paid enrich step, choosing the route's own body builder. */
export function enrichStep(): VaultEnrichStep | undefined {
  const route = enrichRoute();
  if (!route) return undefined;
  return enrichStepFor(route, optional('AGENT_VAULT_ENRICH_MAX_USD'));
}

/**
 * The fallback enrich step — a second vendor, tried for any person the first
 * enrich could not fill. Defaults to Buy's batched Apify enricher (up to 10
 * profiles in one paid call, far cheaper). `BUY_PEOPLE_ENRICH_FALLBACK=off`
 * disables it.
 */
export function fallbackEnrichStep(): VaultEnrichStep | undefined {
  if ((optional('BUY_PEOPLE_ENRICH_FALLBACK') ?? 'on').toLowerCase() === 'off') return undefined;
  const route = optional('BUY_PEOPLE_ENRICH_FALLBACK_ROUTE') ?? BUY_ROUTES.apifyProfileEnricher;
  if (route === enrichRoute()) return undefined;
  return { ...enrichStepFor(route, optional('AGENT_VAULT_ENRICH_FALLBACK_MAX_USD')), fallback: true };
}

/** Build a search step's body builder for the chosen route. */
function searchBodyFor(
  route: string,
  maxResults: number,
): (company: string, roles: string[]) => unknown {
  if (route.includes('apify') || route.includes('profile-search')) {
    // A keyword route: keep the ICP roles in the query with the company, and let
    // the finder prefer the company match client-side.
    return (company, roles) => apifyProfileSearchBody([...roles, company].join(' ').trim(), maxResults);
  }
  return (company, roles) => linkedinSearchBody(company, roles, maxResults);
}

/** Build an enrich step for the chosen route (per-call or batched). */
function enrichStepFor(route: string, maxAmountUsd?: string): VaultEnrichStep {
  if (route.includes('apify') || route.includes('profile-scraper')) {
    const batchSize = enrichBatchSize(route);
    return {
      route,
      maxAmountUsd: maxAmountUsd ?? enrichPriceUsd(route, batchSize),
      batchSize,
      buildBatch: (urls) => apifyProfileEnricherBody(urls),
    };
  }
  const isClay = route.includes('clay');
  return {
    route,
    maxAmountUsd: maxAmountUsd ?? enrichPriceUsd(route),
    build: (profileUrl) => (isClay ? clayPersonBody(profileUrl) : contactoutQuery(profileUrl)),
  };
}

export type { VaultDataPurchase };
