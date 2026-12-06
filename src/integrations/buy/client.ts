/**
 * Buy (https://usebuy.ai) route helpers.
 *
 * The crew buys its data and inference per request from Buy-published routes.
 * Two rails reach them, and both are the sponsor's own:
 *   - the Agent Vault agent wallet (`payRequest`), which pays a Buy route and
 *     returns its body — the employee-enrichment path (people search, then a
 *     per-person enrich; see `routes.ts`), and
 *   - the x402 buyer (`@x402/fetch`), which pays a 402 challenge from the Altana
 *     session — the inference path (`BUY_INFERENCE_ROUTE`).
 *
 * A paid call to a Buy route is what the event rewards in every track, so keep
 * every optional paid route here in one place.
 */
import { optional } from '../../lib/env.ts';

/** Buy's public gateway: the host every Buy route shares. */
export const BUY_GATEWAY = 'https://gateway.usebuy.ai';

/** The paid inference route (x402), or the plain x402 endpoint as a fallback. */
export function inferenceRoute(): string | undefined {
  return optional('BUY_INFERENCE_ROUTE') ?? optional('X402_INFERENCE_ENDPOINT');
}

/** A legacy alias for the paid people-search route (Agent Vault agent wallet). */
export function dataRoute(): string | undefined {
  return optional('AGENT_VAULT_DATA_ROUTE') ?? optional('BUY_DATA_ROUTE');
}

/** True when a URL is served by Buy's gateway or its own routes. */
export function isBuyRoute(url: string): boolean {
  return url.includes('usebuy.ai');
}
