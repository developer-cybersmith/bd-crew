/**
 * x402 seller endpoint — the crew's paid cohort job.
 *
 * A client commissions a cohort by paying over x402 (USA₮/USDC on Celo). The
 * facilitator verifies and settles; the middleware then runs our handler.
 *
 * Selling needs an X402_API_KEY (a human creates it at https://x402.celo.org).
 * Without it `/verify` still works but `/settle` fails, so we refuse to start.
 *
 * Settlement is submitted by the facilitator, so the crew's ERC-8021 tag does
 * NOT appear on x402 settlement txs. The client's PaymentTo registration is what
 * ties the revenue to the entry.
 */
import { Hono } from 'hono';
import { getAddress } from 'viem';
import { paymentMiddleware, x402ResourceServer } from '@x402/hono';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { ConfigError } from '../../lib/errors.ts';
import { optional, required } from '../../lib/env.ts';
import { recordEvidence, type EvidenceRow } from '../../lib/evidence.ts';
import { Logger } from '../../lib/log.ts';
import { resolveNetwork, resolveToken, toBaseUnits, X402_FACILITATOR, type Network } from '../../lib/network.ts';

const log = new Logger('seller');

export interface SellerConfig {
  network?: string;
  payTo: `0x${string}`;
  /** Price per cohort in whole dollars, e.g. "0.25". */
  priceUsd: string;
  /** Token symbol to price in (USDC or USAT). */
  asset?: string;
  facilitatorUrl: string;
  apiKey: string;
  path: string;
}

export function sellerConfigFromEnv(): SellerConfig {
  const net = resolveNetwork();
  return {
    network: net.name,
    payTo: getAddress(required('SELLER_PAY_TO', 'the wallet that receives x402 revenue')),
    priceUsd: optional('X402_COHORT_PRICE_USD') ?? '0.25',
    asset: optional('X402_COHORT_ASSET') ?? 'USDC',
    facilitatorUrl: X402_FACILITATOR[net.name],
    apiKey: required('X402_API_KEY', 'seller settlements need it — create one at https://x402.celo.org'),
    path: optional('X402_COHORT_PATH') ?? '/cohort',
  };
}

/** The facilitator client, with the metering key attached to every call. */
export function facilitatorClient(config: SellerConfig): HTTPFacilitatorClient {
  return new HTTPFacilitatorClient({
    url: config.facilitatorUrl,
    createAuthHeaders: async () => {
      const headers = { 'X-API-Key': config.apiKey };
      return { verify: headers, settle: headers, supported: headers };
    },
  });
}

export interface CohortJob {
  jobId: string;
  icp: string;
  limit?: number;
}

/**
 * The revenue evidence row for one settled x402 fee. Pure, so it is testable.
 * The facilitator submits the settlement, so no ERC-8021 tag is on it; the
 * registered PayTo address is what attributes the income to the entry.
 */
export function settlementEntry(
  config: SellerConfig,
  net: Network,
  result: { transaction: string; payer?: string; amount?: string },
): Omit<EvidenceRow, 'ts'> {
  return {
    claim: `x402 cohort fee received — ${config.priceUsd} ${config.asset ?? 'USDC'}`,
    kind: 'x402-settlement-received',
    txHash: result.transaction,
    url: `${net.explorer}/tx/${result.transaction}`,
    note: `payer ${result.payer ?? 'unknown'}${result.amount ? `; amount ${result.amount}` : ''}; payTo ${config.payTo}; submitted by the x402 facilitator, so it carries no ERC-8021 tag`,
  };
}

export type CohortHandler = (job: CohortJob) => Promise<unknown>;

/**
 * Build the seller app. `onPaid` runs only after a payment settles.
 * The price object is explicit (never a bare "$0.25") so the asset and its
 * EIP-712 domain are pinned — a bare dollar price silently resolves to USDC.
 */
export function buildSellerApp(config: SellerConfig, onPaid: CohortHandler): Hono {
  const net = resolveNetwork(config.network);
  const token = resolveToken(config.asset ?? 'USDC', net);
  const amount = toBaseUnits(config.priceUsd, token);
  if (amount === '0') throw new ConfigError(`price ${config.priceUsd} rounds to zero ${token.symbol}`);

  const server = new x402ResourceServer(facilitatorClient(config));
  server.register('eip155:*', new ExactEvmScheme());

  // Revenue evidence. The facilitator submits the settlement, so the crew's
  // ERC-8021 tag cannot be on it; the registered PayTo address is how x402 income
  // is attributed to the entry. Record each settled fee the moment it lands, with
  // the payer and the amount, so "open for business" is provable from the ledger.
  server.onAfterSettle(async (ctx) => {
    const result = ctx.result;
    if (!result.success || !result.transaction) return;
    log.info('cohort fee settled', { txHash: result.transaction, payer: result.payer, amount: result.amount });
    recordEvidence(settlementEntry(config, net, result));
  });
  server.onSettleFailure(async (ctx) => {
    log.error('cohort fee settlement failed', { error: ctx.error.message });
  });

  const routes = {
    [`POST ${config.path}`]: {
      accepts: [
        {
          scheme: 'exact' as const,
          network: net.caip2,
          payTo: config.payTo,
          price: {
            amount,
            asset: token.address,
            extra: { name: token.domainName, version: token.domainVersion },
          },
        },
      ],
      description: 'Commission a prospecting cohort build',
    },
  };

  const app = new Hono();
  app.use(paymentMiddleware(routes as never, server as never));
  app.get('/health', (c) => c.json({ ok: true, network: net.name, path: config.path, asset: token.symbol }));

  app.post(config.path, async (c) => {
    let payload: Partial<CohortJob> = {};
    try {
      payload = (await c.req.json()) as Partial<CohortJob>;
    } catch {
      // An empty body is allowed: use the configured ICP.
    }
    const job: CohortJob = {
      jobId: payload.jobId ?? `job_${Date.now().toString(36)}`,
      icp: payload.icp ?? optional('COHORT_ICP') ?? 'voice-AI customer automation -> US neobanks & card processors',
      ...(payload.limit ? { limit: payload.limit } : {}),
    };
    const result = await onPaid(job);
    return c.json({ jobId: job.jobId, status: 'accepted', result });
  });

  return app;
}
