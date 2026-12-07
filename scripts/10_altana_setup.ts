#!/usr/bin/env tsx
/**
 * 10 — Altana owner setup: create the wallet, grant the Manager's session, and
 *      make it able to pay over x402.
 *
 *   npm run altana:setup -- --quote     # print what the grant would cost; send nothing
 *   npm run altana:setup                # create/grant/approve, then save the session
 *   npm run altana:setup -- --revoke    # revoke the stored session in one transaction
 *
 * Owner-side only: it needs ALTANA_ADMIN_KEY (the wallet owner) and
 * ALTANA_SESSION_KEY (the key the agent will spend with). It writes the granted
 * session — WITHOUT key material — to .state/altana-session.json, which the
 * agent process reads.
 *
 * What the session gets, all enforced on-chain by the Altana account contract:
 *   - a per-token spend cap (ALTANA_SPEND_CAP_USD)
 *   - a call allowlist (the token and Permit2, plus ALTANA_ALLOWLIST)
 *   - an expiry (ALTANA_EXPIRES_AT, or now + 48h)
 * One transaction revokes it.
 */
import { PERMIT2, explorerAddress, resolveNetwork, resolveToken, type Network } from '../src/lib/network.ts';
import { loadEnv, optional } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { recordEvidence } from '../src/lib/evidence.ts';
import {
  altanaClient,
  approveForX402,
  createOrLoadWallet,
  grantManagerSession,
  loadLiveSession,
  ownerSigner,
  reprovisionWallet,
  saveSession,
  sessionFilePath,
  sessionSigner,
  storedWalletAddress,
} from '../src/integrations/altana/client.ts';

const log = new Logger('altana-setup');

/** JSON with BigInt rendered as a string: the SDK returns wei amounts as BigInt. */
function stringify(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function expiryFromEnv(): Date {
  const raw = optional('ALTANA_EXPIRES_AT');
  const at = raw ? new Date(raw) : new Date(Date.now() + 48 * 3600_000);
  if (Number.isNaN(at.getTime())) throw new Error('ALTANA_EXPIRES_AT is not a valid date');
  return at;
}

function allowlistFor(net: Network): `0x${string}`[] {
  const token = resolveToken(optional('ALTANA_TOKEN') ?? 'USDC', net);
  const extra = (optional('ALTANA_ALLOWLIST') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean) as `0x${string}`[];
  const set = new Set<string>([token.address, PERMIT2, ...extra].map((a) => a.toLowerCase()));
  return [...set] as `0x${string}`[];
}

async function revoke(): Promise<void> {
  const net = resolveNetwork();
  const live = await loadLiveSession();
  if (!live) throw new Error('no granted session on disk to revoke');
  const client = await altanaClient(net);
  const result = await client.revokeSession({ wallet: { address: live.wallet }, signer: await ownerSigner(), session: live.session });
  log.info('session revoked', { status: result.status, keyId: result.keyId, txHash: result.transactionHash });
  if (result.status !== 'revoked') {
    process.stderr.write(`${stringify(result.legs)}\n`);
    process.exitCode = 1;
    return;
  }
  if (result.transactionHash) {
    recordEvidence({
      claim: 'Altana session revoked — one transaction kills the Manager spending authority',
      kind: 'altana-revocation',
      txHash: result.transactionHash,
      note: `keyId ${result.keyId} on Celo ${net.name}; the account refuses the key from confirmation`,
    });
  }
  process.stdout.write(`revoked ${result.keyId} on ${net.name}\n`);
}

async function main(): Promise<void> {
  loadEnv();
  const net = resolveNetwork();

  if (hasFlag('revoke')) {
    await revoke();
    return;
  }

  const token = resolveToken(optional('ALTANA_TOKEN') ?? 'USDC', net);
  const spendCapUsd = Number(optional('ALTANA_SPEND_CAP_USD') ?? '25');
  const allowlist = allowlistFor(net);
  const expiresAt = expiryFromEnv();
  const admin = await ownerSigner();
  const sessionKey = await sessionSigner();
  const client = await altanaClient(net);

  if (hasFlag('quote')) {
    // The wallet is the smart-account address: ALTANA_WALLET_ADDRESS, else the one
    // already on disk. It is neither the admin key nor the session key.
    const quoteAddress = (optional('ALTANA_WALLET_ADDRESS') ?? storedWalletAddress() ?? admin.address) as `0x${string}`;
    const quote = await client.quoteGrantSession({
      wallet: { address: quoteAddress },
      signer: admin,
      chainId: net.chainId,
      sessionSigner: sessionKey,
      permissions: { calls: allowlist.map((to) => ({ to })) },
      expiry: Math.floor(expiresAt.getTime() / 1000),
    });
    process.stdout.write(`${stringify(quote)}\n`);
    return;
  }

  const { address, created } = await createOrLoadWallet(client);
  log.info(created ? 'wallet created' : 'wallet reused', { address, explorer: explorerAddress(net, address) });

  // The relay keeps the counterfactual auth item from wallet-creation time; if
  // the owner EOA's nonce has moved on since, the grant dies on
  // "Invalid auth item nonce". A fresh provisioning re-signs against the
  // current nonce. Idempotent, and it costs nothing on its own.
  await reprovisionWallet(net);
  log.info('account re-provisioned', { address });

  const grant = await grantManagerSession(client, net, { address }, admin, sessionKey, {
    token,
    spendCapUsd,
    period: 'day',
    allowlist,
    expiresAt,
  });

  if (grant.status !== 'granted') {
    process.stderr.write(`${stringify(grant.legs)}\n`);
    log.error('grant failed — the wallet may need funding for relay fees', { address });
    process.exitCode = 1;
    return;
  }

  log.info('session granted', {
    keyId: grant.keyId,
    keyHash: grant.keyHash,
    txHash: grant.transactionHash,
    spendCapUsd,
    token: token.symbol,
    expiresAt: expiresAt.toISOString(),
  });

  const approvals = await approveForX402(client, net, { address }, admin, grant, token);
  log.info('x402 approvals done', { txs: approvals.checker.length });

  const { path } = await saveSession(grant);
  recordEvidence({
    claim: 'Altana session granted to the Manager (spend cap + call allowlist + expiry)',
    kind: 'altana-session-grant',
    ...(grant.transactionHash ? { txHash: grant.transactionHash } : {}),
    note: `keyHash ${grant.keyHash}; cap $${spendCapUsd}/${token.symbol}/day; expires ${expiresAt.toISOString()}`,
  });
  process.stdout.write(
    `${stringify({ wallet: address, keyId: grant.keyId, sessionFile: path, walletExplorer: explorerAddress(net, address) })}\n`,
  );
  log.info('next: fund the wallet with a little USDC for relay fees, then run the cohort', {
    sessionFile: sessionFilePath(),
  });
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
