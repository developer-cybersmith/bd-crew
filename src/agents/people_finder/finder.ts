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
 */
import { optional, number } from '../../lib/env.ts';
import type { AgentVault } from '../../integrations/agentvault/client.ts';
import { BUY_ROUTES, clayPersonBody, contactoutQuery, enrichPriceUsd, linkedinSearchBody, searchTier } from '../../integrations/buy/routes.ts';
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
    return new VaultPaidPeopleFinder(vault, {
      search: searchStep(),
      ...(enrichStep() ? { enrich: enrichStep()! } : {}),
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
    build: (company, roles) => linkedinSearchBody(company, roles, tier.maxResults),
  };
}

/** Build the paid enrich step, choosing the route's own body builder. */
export function enrichStep(): VaultEnrichStep | undefined {
  const route = enrichRoute();
  if (!route) return undefined;
  const isClay = route.includes('clay');
  return {
    route,
    maxAmountUsd: optional('AGENT_VAULT_ENRICH_MAX_USD') ?? enrichPriceUsd(route),
    build: (profileUrl) => (isClay ? clayPersonBody(profileUrl) : contactoutQuery(profileUrl)),
  };
}

export type { VaultDataPurchase };
