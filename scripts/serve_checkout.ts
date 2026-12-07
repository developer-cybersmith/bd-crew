#!/usr/bin/env tsx
/**
 * checkout — the buyer-facing page, served locally.
 *
 *   npm run checkout        # http://127.0.0.1:8403
 *
 * One screen to run the whole x402 buy loop against the running seller:
 * quote the 402, enforce the spend cap, sign the EIP-3009 authorization with the
 * buyer wallet, let the facilitator settle, then show the paid cohort.
 *
 * The buyer is a server-side testnet wallet (X402_PAYER_PRIVATE_KEY). It signs
 * off-chain and holds no gas: the facilitator submits the transfer. The page is
 * a demo surface and says so; it never invents a price or a settlement hash.
 */
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createPublicClient, http, erc20Abi, getAddress } from 'viem';
import { loadEnv, optional } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { PolicyError } from '../src/lib/errors.ts';
import { resolveNetwork, resolveToken, explorerTx } from '../src/lib/network.ts';
import { quote, guard, pay, extractPriceUsd } from '../src/integrations/x402/buyer.ts';
import { checkoutPage } from '../src/integrations/x402/checkout_page.ts';
import { accountFromPrivateKey } from '../src/lib/wallet.ts';

const log = new Logger('checkout');

interface TraceStep {
  index: number;
  ok: boolean;
  detail: string;
}

/** One registered agent's work and its handoff, for the crew panel. */
interface PipelineStage {
  agent: string;
  agentId: string;
  txHash: string;
  title: string;
  work: string[];
  handoffTo?: string;
  handoffWhat?: string;
}

const short = (hash: string) => `${hash.slice(0, 10)}…`;

/** Full agent identity lookup; the page truncates hashes for display. */
const full = (a: { agentId?: string; txHash?: string } | undefined) => ({ agentId: a?.agentId ?? 'unregistered', txHash: a?.txHash ?? '' });

/**
 * Turn the cohort report into the four registered agents' work and the
 * handoffs between them. Built from the report only — nothing is invented.
 */
function pipelineFrom(result: {
  cohortId?: string;
  agents?: Array<{ role: string; agentId: string; txHash: string }>;
  scored?: Array<{ domain: string; fitScore: number; band: string; pass: boolean }>;
  qualified?: number;
  purchases?: Array<{ what: string; amountUsd?: number; vendor?: string; phase?: string; txHash?: string }>;
  contactList?: Array<{ name: string; title?: string; domain: string }>;
  vaultSession?: { handle?: string };
  drafts?: Array<{ draftId: string; to: { name: string }; subject: string }>;
  budgetRemainingUsd?: number;
}): PipelineStage[] {
  const ids = new Map((result.agents ?? []).map((a) => [a.role, a]));
  const role = (name: string) => {
    const a = ids.get(name);
    return { agentId: a?.agentId ?? 'unregistered', txHash: short(a?.txHash ?? '') };
  };

  const scored = result.scored ?? [];
  const purchases = result.purchases ?? [];
  const search = purchases.filter((p) => p.phase === 'search');
  const enrich = purchases.filter((p) => p.phase === 'enrich');
  const groups = new Map<string, { count: number; amount: number }>();
  for (const p of enrich) {
    const key = `${p.vendor ?? 'vendor'} @ $${p.amountUsd ?? 0}`;
    const g = groups.get(key) ?? { count: 0, amount: 0 };
    g.count += 1;
    g.amount += p.amountUsd ?? 0;
    groups.set(key, g);
  }
  const enrichLine = [...groups.entries()]
    .map(([key, g]) => `${g.count} enrich via ${key} each = $${g.amount.toFixed(2)}`)
    .join('; ');

  const manager = full(ids.get('manager'));
  const stages: PipelineStage[] = [
    {
      agent: 'manager',
      ...manager,
      title: 'Orchestrator — runs the pipeline, owns the session wallet',
      work: [
        `took the paid job (cohort ${result.cohortId ?? '?'})`,
        `commission budget $${(25 - (result.budgetRemainingUsd ?? 0)).toFixed(3)} spent of $25, $${(result.budgetRemainingUsd ?? 0).toFixed(3)} left`,
        purchases.length > 0 ? `checked and committed ${purchases.length} paid purchases` : 'no paid purchases this run',
      ],
      handoffTo: 'enrichment',
      handoffWhat: 'the candidate companies, with the ICP rubric',
    },
    {
      agent: 'enrichment',
      ...full(ids.get('enrichment')),
      title: 'Scores each company against the ICP rubric',
      work: [
        ...scored.slice(0, 3).map((s) => `${s.domain} — fit ${s.fitScore}, ${s.band}${s.pass ? ', qualified' : ', rejected'}`),
        ...(scored.length > 3 ? [`…and ${scored.length - 3} more`] : []),
        `${result.qualified ?? scored.filter((s) => s.pass).length} of ${scored.length} passed the threshold`,
      ],
      handoffTo: 'people_finder',
      handoffWhat: 'qualified domains, plus the vault session handle (never credentials)',
    },
    {
      agent: 'people_finder',
      ...full(ids.get('people_finder')),
      title: 'Signs in through Agent Vault, buys people data',
      work: [
        `vaulted login ${result.vaultSession?.handle ?? '—'} (the vault substitutes the credentials; the crew holds none)`,
        search.length > 0
          ? `${search.length} search call${search.length === 1 ? '' : 's'} via ${search[0]?.vendor ?? 'vendor'} — $${search.reduce((s, p) => s + (p.amountUsd ?? 0), 0).toFixed(3)}`
          : 'no search call this run',
        enrichLine || 'no enrich calls this run',
        `${result.contactList?.length ?? 0} contacts found`,
      ],
      handoffTo: 'messenger',
      handoffWhat: 'contacts joined with each company\u2019s fit signals',
    },
    {
      agent: 'messenger',
      ...full(ids.get('messenger')),
      title: 'Drafts first touches; a human approves every send',
      work: [
        `${result.drafts?.length ?? 0} drafts queued for review, status pending_review`,
        result.drafts?.[0] ? `example: “${result.drafts[0].subject}” to ${result.drafts[0].to.name}` : 'no drafts this run',
        'nothing is ever sent without a human approval',
      ],
    },
  ];
  return stages;
}

async function main(): Promise<void> {
  loadEnv();

  const net = resolveNetwork();
  const token = resolveToken(optional('X402_COHORT_ASSET') ?? 'USDC', net);
  const sellerUrl = optional('SELLER_URL') ?? `http://127.0.0.1:${optional('SELLER_PORT') ?? '8402'}/cohort`;
  const priceUsd = optional('X402_COHORT_PRICE_USD') ?? '0.25';
  const defaultIcp = optional('COHORT_ICP') ?? 'voice-AI customer automation -> US neobanks & card processors';
  const cap = optional('X402_MAX_AMOUNT_PER_PAYMENT') ?? '0.50';
  const keyPlaceholder = (optional('X402_API_KEY') ?? '').startsWith('dev-') || !optional('X402_API_KEY');

  const payerKey = optional('X402_PAYER_PRIVATE_KEY');
  if (!payerKey) {
    throw new Error('missing X402_PAYER_PRIVATE_KEY — this page pays as a server-side buyer wallet, so it needs one');
  }
  const payer = accountFromPrivateKey(payerKey, 'X402_PAYER_PRIVATE_KEY');
  const client = createPublicClient({ transport: http(net.rpcUrl) });

  const usdcBalance = async (): Promise<number> => {
    const raw = await client.readContract({
      address: getAddress(token.address),
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [getAddress(payer.address)],
    });
    return Number(raw) / 10 ** token.decimals;
  };

  const sellerUp = async (): Promise<boolean> => {
    try {
      const res = await fetch(new URL('/health', sellerUrl), { signal: AbortSignal.timeout(2500) });
      return res.ok;
    } catch {
      return false;
    }
  };

  const app = new Hono();

  app.get('/', async (c) => {
    const [balance, up] = await Promise.all([usdcBalance().catch(() => 0), sellerUp()]);
    return c.html(
      checkoutPage({
        network: net.isMainnet ? 'Celo mainnet' : 'Celo Sepolia',
        chainId: net.chainId,
        explorer: net.explorer,
        asset: token.symbol,
        assetAddress: token.address,
        sellerUrl,
        payer: payer.address,
        payerUsdc: balance.toFixed(2),
        sellerUp: up,
        priceUsd,
        keyPlaceholder,
        defaultIcp,
      }),
    );
  });

  app.get('/api/state', async (c) => {
    const [balance, up] = await Promise.all([usdcBalance().catch(() => 0), sellerUp()]);
    return c.json({
      network: net.name,
      chainId: net.chainId,
      asset: token.symbol,
      sellerUrl,
      payer: payer.address,
      payerUsdc: balance,
      sellerUp: up,
      priceUsd,
      keyPlaceholder,
    });
  });

  app.post('/api/pay', async (c) => {
    let body: { icp?: string; limit?: number } = {};
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      // An empty body is allowed: use the defaults above.
    }
    const icp = body.icp?.trim() || defaultIcp;
    const limit = body.limit && body.limit > 0 ? body.limit : 5;
    const request = {
      url: sellerUrl,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ icp, limit }),
    };

    const trace: TraceStep[] = [];
    const balanceBefore = await usdcBalance().catch(() => 0);

    // Step 1 — the free 402 quote.
    let challenge;
    try {
      challenge = await quote(net, request);
    } catch (err) {
      trace.push({ index: 0, ok: false, detail: `seller unreachable: ${(err as Error).message}` });
      return c.json({ ok: false, trace, error: (err as Error).message, balanceBefore });
    }
    const price = extractPriceUsd(challenge.requirements);
    const accepts = (challenge.requirements as { accepts?: Array<{ payTo?: string; network?: string }> } | undefined)
      ?.accepts?.[0];
    trace.push({
      index: 0,
      ok: challenge.required,
      detail: challenge.required
        ? `HTTP ${challenge.status} · ${price ?? '?'} ${token.symbol} to ${accepts?.payTo ?? 'unknown'}`
        : `HTTP ${challenge.status} · the route answered without a payment challenge`,
    });
    if (!challenge.required) {
      return c.json({
        ok: false,
        trace,
        error: 'The seller did not return a 402. Check that the seller and the checkout page point at the same route.',
        balanceBefore,
      });
    }

    // Step 2 — refuse above the cap, before signing anything.
    try {
      if (price === undefined) throw new PolicyError('the 402 challenge carried no readable price, so the cap cannot be checked');
      guard(price, cap);
      trace.push({ index: 1, ok: true, detail: `$${price} ${token.symbol} is within the $${cap} cap` });
    } catch (err) {
      trace.push({ index: 1, ok: false, detail: (err as Error).message });
      return c.json({ ok: false, trace, error: (err as Error).message, balanceBefore });
    }

    // Step 3 — sign, settle, retry.
    let paid;
    try {
      paid = await pay(net, { ...request, maxAmountUsd: cap });
    } catch (err) {
      trace.push({ index: 2, ok: false, detail: (err as Error).message });
      return c.json({ ok: false, trace, error: (err as Error).message, balanceBefore });
    }
    const settled = Boolean(paid.txHash) || (paid.status >= 200 && paid.status < 300);
    trace.push({
      index: 2,
      ok: settled,
      detail: paid.txHash
        ? `HTTP ${paid.status} · settled ${paid.txHash.slice(0, 18)}…`
        : `HTTP ${paid.status} · no settlement hash — ${paid.body.slice(0, 160)}`,
    });
    if (!settled) {
      // Name the real blocker instead of guessing. The seller echoes the
      // facilitator's reason; the two common ones are an empty buyer wallet and
      // a seller that cannot settle (no real facilitator key).
      let error: string;
      if (paid.body.includes('insufficient_funds')) {
        error = `The buyer wallet has no ${token.symbol}. Send testnet ${token.symbol} on Celo Sepolia to ${payer.address}, then run it again.`;
      } else if (paid.body.includes('insufficient_credits') || keyPlaceholder) {
        error = 'The seller could not settle: the facilitator API key is a placeholder. Put a real X402_API_KEY in .env and restart the seller.';
      } else {
        error = `Payment did not settle: ${paid.body.slice(0, 240)}`;
      }
      return c.json({ ok: false, trace, error, balanceBefore });
    }

    // Step 4 — the paid work already ran inside the seller.
    let result: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(paid.body) as { result?: Record<string, unknown> };
      result = parsed.result ?? {};
    } catch {
      // The body is shown in the trace above; a parse failure is not fatal.
    }
    trace.push({
      index: 3,
      ok: true,
      detail: `cohort ${String(result.cohortId ?? '?')} · ${String(result.qualified ?? '?')} qualified · ${String(result.contacts ?? '?')} contacts`,
    });

    const balanceAfter = await usdcBalance().catch(() => balanceBefore);
    log.info('checkout paid', { txHash: paid.txHash, icp, limit, price });

    return c.json({
      ok: true,
      trace,
      priceUsd: price,
      settlement: { txHash: paid.txHash, explorer: explorerTx(net, paid.txHash ?? '') },
      result,
      pipeline: pipelineFrom(result),
      balanceBefore,
      balanceAfter: balanceAfter.toFixed(2),
    });
  });

  const port = Number(optional('CHECKOUT_PORT') ?? 8403);
  serve({ fetch: app.fetch, port }, (info) => {
    log.info('checkout listening', {
      port: info.port,
      url: `http://127.0.0.1:${info.port}`,
      seller: sellerUrl,
      payer: payer.address,
      network: net.name,
    });
  });
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});