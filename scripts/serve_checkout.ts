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
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, optional } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { PolicyError } from '../src/lib/errors.ts';
import { resolveNetwork, resolveToken, explorerTx } from '../src/lib/network.ts';
import { quote, guard, pay, extractPriceUsd } from '../src/integrations/x402/buyer.ts';
import { checkoutPage } from '../src/integrations/x402/checkout_page.ts';
import { crewPage, type CrewView } from '../src/integrations/x402/crew_page.ts';
import { accountFromPrivateKey } from '../src/lib/wallet.ts';

const log = new Logger('checkout');

interface TraceStep {
  index: number;
  ok: boolean;
  detail: string;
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

  app.get('/run', async (c) => {
    const cohortsDir = resolve(process.cwd(), '.state', 'cohorts');
    const cohorts = existsSync(cohortsDir)
      ? readdirSync(cohortsDir)
          .filter((f) => f.endsWith('.json'))
          .map((f) => f.replace(/\.json$/, ''))
          .sort()
          .reverse()
      : [];
    const requested = c.req.query('cohort');
    const cohortId = requested && cohorts.includes(requested) ? requested : cohorts[0];

    if (!cohortId) {
      return c.html(
        '<p style="font:15px system-ui;color:#94a3b8;padding:40px">No run records yet. Pay for a cohort on the <a style="color:#38bdf8" href="/">checkout page</a> first.</p>',
      );
    }

    // The run record is the single source: nothing on the page is invented.
    const raw = JSON.parse(readFileSync(resolve(cohortsDir, `${cohortId}.json`), 'utf8')) as Record<string, unknown>;
    const drafts = (raw.drafts as Array<Record<string, unknown>>) ?? [];
    const vault = (raw.vaultSession as { handle?: string } | undefined)?.handle;
    const settlements = existsSync(resolve(process.cwd(), '.state', 'settlements.json'))
      ? (JSON.parse(readFileSync(resolve(process.cwd(), '.state', 'settlements.json'), 'utf8')) as Record<
          string,
          { txHash: string; payer: string; priceUsd?: number }
        >)
      : {};
    const settlement = settlements[cohortId];

    const view: CrewView = {
      cohortId,
      icp: String(raw.icp ?? ''),
      createdAt: String(raw.createdAt ?? ''),
      settlementTx: settlement?.txHash,
      payer: settlement?.payer,
      priceUsd: settlement?.priceUsd !== undefined ? String(settlement.priceUsd) : undefined,
      budgetRemainingUsd: Number(raw.budgetRemainingUsd ?? 0),
      vaultSession: vault,
      agents: (raw.agents as CrewView['agents']) ?? [],
      scored: (raw.scored as CrewView['scored']) ?? [],
      contacts: (raw.contacts as CrewView['contacts']) ?? [],
      drafts: drafts.map((d) => {
        const to = d.to as { name: string; title: string; company: string } | undefined;
        return {
          draftId: String(d.draftId ?? ''),
          name: to?.name ?? 'unknown',
          title: to?.title ?? '',
          company: to?.company ?? '',
          subject: String(d.subject ?? ''),
          body: String(d.body ?? ''),
          groundedIn: (d.groundedIn as string[]) ?? [],
          status: String(d.status ?? 'pending_review'),
        };
      }),
      purchases: (raw.purchases as CrewView['purchases']) ?? [],
    };
    return c.html(crewPage(view, cohorts));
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

    // Remember the settlement for the crew page: the run record holds the work,
    // the payment receipt completes the picture.
    const cohortId = String(result.cohortId ?? '');
    if (cohortId && paid.txHash) {
      const file = resolve(process.cwd(), '.state', 'settlements.json');
      const all = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>) : {};
      all[cohortId] = { txHash: paid.txHash, payer: payer.address, priceUsd: price };
      mkdirSync(resolve(process.cwd(), '.state'), { recursive: true });
      writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`, 'utf8');
    }

    return c.json({
      ok: true,
      trace,
      priceUsd: price,
      settlement: { txHash: paid.txHash, explorer: explorerTx(net, paid.txHash ?? '') },
      result,
      runUrl: cohortId ? `/run?cohort=${encodeURIComponent(cohortId)}` : undefined,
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