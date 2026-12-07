/**
 * Buy (https://usebuy.ai) route helpers.
 *
 * The crew buys its data per request from Buy-published routes. The rail is
 * the sponsor's own: the Agent Vault agent wallet (`payRequest`), which pays a
 * Buy route and returns its body — the employee-enrichment path (people
 * search, then a per-person enrich; see `routes.ts`).
 *
 * A paid call to a Buy route is what the event rewards in every track, so keep
 * every optional paid route here in one place.
 */
import { optional } from '../../lib/env.ts';

/** Buy's public gateway: the host every Buy route shares. */
export const BUY_GATEWAY = 'https://gateway.usebuy.ai';

/** A legacy alias for the paid people-search route (Agent Vault agent wallet). */
export function dataRoute(): string | undefined {
  return optional('AGENT_VAULT_DATA_ROUTE') ?? optional('BUY_DATA_ROUTE');
}

/** True when a URL is served by Buy's gateway or its own routes. */
export function isBuyRoute(url: string): boolean {
  return url.includes('usebuy.ai');
}
