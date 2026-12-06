#!/usr/bin/env tsx
/**
 * verify — re-check every tx hash in the evidence ledger against Celo's public RPC.
 *
 *   npm run verify
 *
 * Read-only; needs no API key and no secret. For each row it confirms the receipt
 * status is success and, for transactions the crew sent directly, that the
 * ERC-8021 attribution tag is present. x402 settlements are submitted by the
 * facilitator, so they are checked for success only, plus the payer in the note.
 */
import { loadEnv, optional } from '../src/lib/env.ts';
import { readEvidence } from '../src/lib/evidence.ts';
import { resolveNetwork, explorerTx } from '../src/lib/network.ts';
import { publicClient, verifyTag } from '../src/lib/wallet.ts';
import type { Hex } from 'viem';

interface Check {
  index: number;
  claim: string;
  txHash: string | null;
  status: 'ok' | 'failed' | 'missing' | 'no-hash';
  tagged?: boolean;
  /** For an x402 row: does the payer in the note match the Altana session wallet? */
  payerMatch?: boolean;
  link?: string;
  note?: string;
}

/** The first address in a note, if any. Used to check the x402 payer. */
function payerIn(note: string | undefined): string | undefined {
  return /0x[0-9a-fA-F]{40}/.exec(note ?? '')?.[0];
}

async function main(): Promise<void> {
  loadEnv();
  const net = resolveNetwork();
  const client = publicClient(net);
  const rows = readEvidence();

  if (rows.length === 0) {
    process.stdout.write('no evidence rows yet — add hashes with the run, then run this again\n');
    return;
  }

  const checks: Check[] = [];
  const sessionWallet = optional('ALTANA_WALLET_ADDRESS')?.toLowerCase();
  for (const [i, row] of rows.entries()) {
    if (!row.txHash) {
      checks.push({ index: i + 1, claim: row.claim, txHash: null, status: 'no-hash' });
      continue;
    }
    const hash = row.txHash as Hex;
    const link = explorerTx(net, hash);
    try {
      const receipt = await client.getTransactionReceipt({ hash });
      const ok = receipt.status === 'success';
      const tagged =
        row.kind === 'erc8004-registration' ||
        row.kind === 'erc8021-tagged-tx' ||
        row.kind === 'altana-session-spend' ||
        row.kind === 'altana-session-grant' ||
        row.kind === 'altana-revocation'
          ? (await verifyTag(net, hash)).length > 0
          : undefined;
      // Flaw fix: the x402 payer must be the Altana wallet, not a stray EOA, or the
      // cap does not govern the payment. Compare the note's payer to the session wallet.
      let payerMatch: boolean | undefined;
      if (sessionWallet && (row.kind === 'x402-settlement-received' || row.kind === 'x402-payment')) {
        const payer = payerIn(row.note);
        if (payer) payerMatch = payer.toLowerCase() === sessionWallet;
      }
      checks.push({
        index: i + 1,
        claim: row.claim,
        txHash: hash,
        status: ok ? 'ok' : 'failed',
        ...(tagged !== undefined ? { tagged } : {}),
        ...(payerMatch !== undefined ? { payerMatch } : {}),
        link,
        ...(row.note ? { note: row.note } : {}),
      });
    } catch {
      checks.push({ index: i + 1, claim: row.claim, txHash: hash, status: 'missing', link });
    }
  }

  const failed = checks.filter(
    (c) => c.status === 'failed' || c.status === 'missing' || c.tagged === false || c.payerMatch === false,
  );
  process.stdout.write(`${JSON.stringify({ rpc: net.rpcUrl, checks }, null, 2)}\n`);
  if (failed.length > 0) {
    process.stderr.write(`${failed.length} evidence row(s) failed verification\n`);
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
