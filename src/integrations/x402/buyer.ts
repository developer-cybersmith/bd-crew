/**
 * x402 buyer loop — pay per request over x402 on Celo, capped per payment.
 *
 * Four steps, matching docs/reference/x402-buyer-loop.md:
 *   1. quote  — read the 402 challenge (free, signs nothing)
 *   2. guard  — refuse anything above the per-payment cap BEFORE signing
 *   3. pay    — @x402/fetch signs the stablecoin authorization and retries
 *   4. report — return the settlement tx hash (payer-side evidence)
 *
 * The payer is the agent wallet. x402 settlements are submitted by the
 * facilitator, so the crew's ERC-8021 tag does NOT attach to them; evidence the
 * spend from the payer side instead (the settlement hash + Transfer event).
 */
import { ExternalError, PolicyError } from '../../lib/errors.ts';
import { optional } from '../../lib/env.ts';
import type { Network } from '../../lib/network.ts';
import { accountFromEnv, accountFromPrivateKey } from '../../lib/wallet.ts';

/**
 * The wallet that signs x402 payments with a plain key.
 *
 * Preferred order: an Altana session (see `BuyOptions.session`) signs instead —
 * that is the wallet the Altana track wants paying. `X402_PAYER_PRIVATE_KEY` is
 * the fallback for a plain EOA payer; otherwise the agent key is used.
 */
function payerAccount() {
  const dedicated = optional('X402_PAYER_PRIVATE_KEY');
  return dedicated ? accountFromPrivateKey(dedicated, 'X402_PAYER_PRIVATE_KEY') : accountFromEnv();
}

const PAYMENT_REQUIRED = 'payment-required';
const PAYMENT_RESPONSE = 'x-payment-response';

/**
 * A payer that is not a plain key. An Altana session implements this: the SDK
 * signs the authorization with the session key and the account contract enforces
 * the session's cap and approvals.
 */
export interface X402SessionPayer {
  /** True when this payer enforces its limits on-chain (an Altana session). */
  readonly onchain: boolean;
  /** The wallet the payment comes from, for the evidence row. */
  readonly address: string;
  payX402(url: string, init?: RequestInit): Promise<{
    status: number;
    body: string;
    contentType: string | null;
    txHash?: string;
  }>;
}

export interface BuyOptions {
  url: string;
  method?: string;
  body?: string;
  /** Hard per-payment cap in USD, e.g. "0.50". Defaults to X402_MAX_AMOUNT_PER_PAYMENT. */
  maxAmountUsd?: string;
  headers?: Record<string, string>;
  /** Pay from this session instead of a plain key (the Altana path). */
  session?: X402SessionPayer;
}

export interface Quote {
  url: string;
  status: number;
  required: boolean;
  /** Decoded payment-required header, when the server sent one. */
  requirements?: unknown;
}

export interface BuyResult {
  url: string;
  status: number;
  paid: boolean;
  contentType: string | null;
  body: string;
  /** Settlement tx hash, read from the x-payment-response header. */
  txHash?: string;
  /** The price the server quoted, when it quoted one, so the caller can record the spend. */
  amountUsd?: number;
}

function decodeBase64Json(value: string | null): unknown {
  if (!value) return undefined;
  try {
    return JSON.parse(Buffer.from(value, 'base64').toString('utf8'));
  } catch {
    return undefined;
  }
}

/** Step 1: call the endpoint with no payment and read the price. Signs nothing. */
export async function quote(net: Network, options: BuyOptions): Promise<Quote> {
  const response = await fetch(options.url, {
    method: options.method ?? 'GET',
    ...(options.body ? { body: options.body } : {}),
    ...(options.headers ? { headers: options.headers } : {}),
  });
  return {
    url: options.url,
    status: response.status,
    required: response.status === 402,
    requirements: decodeBase64Json(response.headers.get(PAYMENT_REQUIRED)),
  };
}

/** Step 2: refuse a price above the cap. Pure, spends nothing. */
export function guard(priceUsd: number, maxAmountUsd: string): void {
  const cap = Number(maxAmountUsd);
  if (!Number.isFinite(cap)) throw new PolicyError(`per-payment cap is not a number: ${maxAmountUsd}`);
  if (priceUsd > cap) {
    throw new PolicyError(`refused before signing: price $${priceUsd} exceeds cap $${cap}`);
  }
}

/** Steps 3 + 4: sign, pay, retry, and report the settlement. */
export async function pay(net: Network, options: BuyOptions): Promise<BuyResult> {
  const cap = options.maxAmountUsd ?? process.env.X402_MAX_AMOUNT_PER_PAYMENT ?? '0.50';
  const account = payerAccount();

  let mods: { fetch: any; evm: any };
  try {
    mods = { fetch: await import('@x402/fetch'), evm: await import('@x402/evm/exact/client') };
  } catch (err) {
    throw new ExternalError(`could not load the x402 client: ${(err as Error).message}`);
  }

  const client = new mods.fetch.x402Client();
  client.setSpendControls({ maxAmountPerPayment: `$${cap}` });
  client.register('eip155:*', new mods.evm.ExactEvmScheme(account, { rpcUrl: net.rpcUrl }));

  const payFetch = mods.fetch.wrapFetchWithPayment(fetch, client);
  let response: Response;
  try {
    response = await payFetch(options.url, {
      method: options.method ?? 'GET',
      ...(options.body ? { body: options.body } : {}),
      ...(options.headers ? { headers: options.headers } : {}),
    });
  } catch (err) {
    throw new ExternalError(`paid request failed: ${(err as Error).message}`, { retryable: true });
  }

  const settlement = decodeBase64Json(response.headers.get(PAYMENT_RESPONSE)) as
    | { transaction?: string; txHash?: string }
    | undefined;
  const body = (await response.text()).slice(0, 8000);

  return {
    url: options.url,
    status: response.status,
    paid: response.headers.has(PAYMENT_RESPONSE),
    contentType: response.headers.get('content-type'),
    body,
    ...(settlement?.transaction ? { txHash: settlement.transaction } : {}),
    ...(settlement?.txHash ? { txHash: settlement.txHash } : {}),
  };
}

/**
 * One paid call with the cap enforced twice: by `guard` on the quoted price when
 * `enforceQuote` is set, and by the SDK's own spend control before it signs.
 *
 * When `options.session` is a live Altana session, the session pays instead and
 * the on-chain cap plus the SDK's approval/spend checks are the enforcement.
 */
export async function buy(net: Network, options: BuyOptions): Promise<BuyResult> {
  const cap = options.maxAmountUsd ?? process.env.X402_MAX_AMOUNT_PER_PAYMENT ?? '0.50';

  // Quote first: the price is what both the cap guard and the budget record need,
  // and a 402 costs nothing.
  const challenge = await quote(net, options);
  const amount = challenge.required ? extractPriceUsd(challenge.requirements) : undefined;
  if (amount !== undefined) guard(amount, cap);

  if (options.session?.onchain) {
    const paid = await options.session.payX402(options.url, {
      method: options.method ?? 'GET',
      ...(options.body ? { body: options.body } : {}),
      ...(options.headers ? { headers: options.headers } : {}),
    });
    return {
      url: options.url,
      status: paid.status,
      paid: Boolean(paid.txHash) || paid.status !== 402,
      contentType: paid.contentType,
      body: paid.body,
      ...(paid.txHash ? { txHash: paid.txHash } : {}),
      ...(amount !== undefined ? { amountUsd: amount } : {}),
    };
  }

  const result = await pay(net, { ...options, maxAmountUsd: cap });
  return { ...result, ...(amount !== undefined ? { amountUsd: amount } : {}) };
}

/** Pull a USD price out of a decoded payment-required payload, if it is there. */
export function extractPriceUsd(requirements: unknown): number | undefined {
  const req = requirements as { accepts?: Array<{ maxAmountRequired?: string; asset?: string }> } | undefined;
  const first = req?.accepts?.[0];
  if (!first) return undefined;
  const raw = first.maxAmountRequired ?? first.asset;
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) return undefined;
  // The scheme quotes base units; USDC-class assets are 6-decimals.
  return value / 1e6;
}
