/**
 * Choose the people finder.
 *
 * Priority:
 *   1. A paid Buy route (`AGENT_VAULT_DATA_ROUTE` or `BUY_DATA_ROUTE`) — the crew
 *      signs in to the vendor through the Agent Vault, then buys the data with the
 *      vault's agent wallet. This is the real path and the vault is load-bearing:
 *      no login means no session handle, and the vendor refuses the data.
 *   2. A direct vendor key (`HUNTER_API_KEY` or `DATA_VENDOR_API_KEY`) — a real
 *      vendor call, no vault. Hunter.io by default; see `vendor.ts`.
 *   3. `MockPeopleFinder` — a deterministic, offline stand-in, marked as mock in the
 *      transcript. Never presented as live.
 */
import { optional } from '../../lib/env.ts';
import type { AgentVault } from '../../integrations/agentvault/client.ts';
import { dataRoute } from '../../integrations/buy/client.ts';
import { MockPeopleFinder, vendorFromEnv, type PeopleFinder } from './vendor.ts';
import { VaultPaidPeopleFinder, type VaultDataPurchase } from './vault_data.ts';

export interface FinderOptions {
  /** The live vault session handle from `vaultedLogin`, proving the signed-in account. */
  sessionHandle?: string;
  /** Called once per paid call, so the cohort report can list what was bought. */
  onPurchase?: (purchase: VaultDataPurchase) => void;
}

export function peopleFinderFromEnv(vault: AgentVault, options: FinderOptions = {}): PeopleFinder {
  const route = dataRoute();
  if (route) {
    const token = optional('AGENT_VAULT_DATA_TOKEN');
    return new VaultPaidPeopleFinder(vault, {
      route,
      maxAmountUsd: optional('AGENT_VAULT_DATA_MAX_USD') ?? '0.05',
      sessionHandle: options.sessionHandle ?? '',
      ...(token ? { token } : {}),
      ...(options.onPurchase ? { onPurchase: options.onPurchase } : {}),
    });
  }
  return vendorFromEnv() ?? new MockPeopleFinder();
}

export type { VaultDataPurchase };
