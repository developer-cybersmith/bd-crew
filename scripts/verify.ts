#!/usr/bin/env tsx
/**
 * verify — re-check every tx hash in the evidence ledger against Celo's public RPC.
 *
 *   npm run verify
 *
 * Read-only; needs no API key and no secret. It does not trust the ledger's own
 * notes: it reads each transaction and receipt from chain.
 *
 *   - receipt status is success,
 *   - a crew-sent tx carries the ERC-8021 attribution tag (read from calldata),
 *   - an x402 row's payer is read from the token `Transfer` log on that tx (the
 *     facilitator submits the settlement, so the payer is the log's `from`, not the
 *     transaction's `from`), and flagged when it is not the Altana session wallet,
 *   - a settlement row's recipient is the registered PayTo address,
 *   - and the ERC-8004 identities in `.state/agents.json` are re-read on-chain
 *     (`ownerOf` and `agentWallet` from the registry).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Hex } from 'viem';
import { loadEnv, optional } from '../src/lib/env.ts';
import { readEvidence } from '../src/lib/evidence.ts';
import { resolveNetwork, explorerTx, type Network } from '../src/lib/network.ts';
import { publicClient, verifyTag, agentAddress } from '../src/lib/wallet.ts';
import { readAgent } from '../src/integrations/erc8004.ts';

interface Check {
  index: number;
  claim: string;
  txHash: string | null;
  status: 'ok' | 'failed' | 'missing' | 'no-hash';
  tagged?: boolean;
  /** The transaction's own `from`. Informational. */
  txFrom?: string;
  /** For an x402 row: the payer read from the token Transfer log. */
  payer?: string;
  /** For an x402 row: does the payer match the Altana session wallet? */
  payerMatch?: boolean;
  link?: string;
  note?: string;
}

interface IdentityCheck {
  role: string;
  agentId: string;
  owner: string;
  ownerMatchesAgentWallet: boolean;
  agentURI?: string;
  scan?: string;
}

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

/** Read the first ERC-20 Transfer log on a tx: the payer (`from`) and recipient. */
function firstTransfer(
  logs: Array<{ address: string; topics: readonly string[]; data: string }>,
): { token: string; from: string; to: string } | undefined {
  for (const log of logs) {
    if (log.topics[0]?.toLowerCase() !== TRANSFER_TOPIC) continue;
    const from = log.topics[1] ? `0x${log.topics[1].slice(-40)}` : '';
    const to = log.topics[2] ? `0x${log.topics[2].slice(-40)}` : '';
    return { token: log.address, from, to };
  }
  return undefined;
}

async function checkIdentities(nets: Network[]): Promise<IdentityCheck[]> {
  // One registry file per network since the mainnet migration; read each.
  const out: IdentityCheck[] = [];
  let wallet: string | undefined;
  try {
    wallet = agentAddress().toLowerCase();
  } catch {
    wallet = undefined;
  }
  for (const net of nets) {
    const path = resolve(process.cwd(), `.state/agents.${net.name}.json`);
    if (!existsSync(path)) continue;
    const reg = JSON.parse(readFileSync(path, 'utf8')) as {
      agents?: Record<string, { agentId: string }>;
    };
    for (const [role, a] of Object.entries(reg.agents ?? {})) {
      try {
        const id = await readAgent(net, BigInt(a.agentId));
        const ownerMatchesAgentWallet = wallet ? id.owner.toLowerCase() === wallet : Boolean(id.owner);
        out.push({
          role: `${role} (${net.name})`,
          agentId: id.agentId,
          owner: id.owner,
          ownerMatchesAgentWallet,
          ...(id.agentURI ? { agentURI: id.agentURI.slice(0, 80) } : {}),
          scan: `https://8004scan.io/agents/celo/${id.agentId}`,
        });
      } catch {
        out.push({ role: `${role} (${net.name})`, agentId: a.agentId, owner: '(read failed)', ownerMatchesAgentWallet: false });
      }
    }
  }
  return out;
}

async function main(): Promise<void> {
  loadEnv();
  // The evidence ledger spans both networks (the testnet rehearsals and the
  // mainnet run), so every hash is looked up on each and judged where it is
  // found. `CELO_NETWORK` only decides which chain is tried first.
  const first = resolveNetwork();
  const nets = first.isMainnet ? [first, resolveNetwork('testnet')] : [first, resolveNetwork('mainnet')];
  const rows = readEvidence();
  const sessionWallet = optional('ALTANA_WALLET_ADDRESS')?.toLowerCase();
  const payTo = optional('SELLER_PAY_TO')?.toLowerCase();

  if (rows.length === 0) {
    process.stdout.write('no evidence rows yet — add hashes with the run, then run this again\n');
    return;
  }

  const checks: Check[] = [];
  for (const [i, row] of rows.entries()) {
    if (!row.txHash) {
      checks.push({ index: i + 1, claim: row.claim, txHash: null, status: 'no-hash' });
      continue;
    }
    const hash = row.txHash as Hex;
    let checked: Check | null = null;
    for (const net of nets) {
      const client = publicClient(net);
      try {
        const receipt = await client.getTransactionReceipt({ hash });
        const tx = await client.getTransaction({ hash });
        const ok = receipt.status === 'success';

        const tagged =
          row.kind === 'erc8004-registration' ||
          row.kind === 'erc8021-tagged-tx' ||
          row.kind === 'altana-session-spend' ||
          row.kind === 'altana-session-grant' ||
          row.kind === 'altana-x402-approval' ||
          row.kind === 'altana-revocation'
            ? (await verifyTag(net, hash)).length > 0
            : undefined;

        // For x402 rows read the payer from the token Transfer log on-chain — the
        // facilitator submits the settlement, so the payer is the log's `from`.
        let payer: string | undefined;
        let payerMatch: boolean | undefined;
        if (row.kind === 'x402-settlement-received' || row.kind === 'x402-payment') {
          const transfer = firstTransfer(receipt.logs as Array<{ address: string; topics: readonly string[]; data: string }>);
          if (transfer) {
            payer = transfer.from;
            if (sessionWallet) payerMatch = transfer.from.toLowerCase() === sessionWallet;
            if (row.kind === 'x402-settlement-received' && payTo) {
              payerMatch = payerMatch !== false && transfer.to.toLowerCase() === payTo;
            }
          }
        }

        checked = {
          index: i + 1,
          claim: row.claim,
          txHash: hash,
          status: ok ? 'ok' : 'failed',
          ...(tagged !== undefined ? { tagged } : {}),
          ...(tx.from ? { txFrom: tx.from } : {}),
          ...(payer ? { payer } : {}),
          ...(payerMatch !== undefined ? { payerMatch } : {}),
          link: explorerTx(net, hash),
          ...(row.note ? { note: row.note } : {}),
        };
        break;
      } catch {
        // Not on this chain; try the next.
      }
    }
    checks.push(
      checked ?? {
        index: i + 1,
        claim: row.claim,
        txHash: hash,
        status: 'missing',
        link: explorerTx(nets[0]!, hash),
      },
    );
  }

  const identities = await checkIdentities(nets);

  // The tag gate covers spend and registration txs. The session grant and the
  // revocation are relay-internal operations the SDK submits without any
  // client-side call data, so they cannot carry the ERC-8021 tag; their
  // `tagged` values are informational and are not counted as failures. Every
  // tx that moves client money — registrations, approvals, spends — is gated.
  const TAG_NOT_REQUIRED = new Set(['altana-session-grant', 'altana-revocation', 'note']);
  const failed = checks.filter(
    (c) =>
      c.status === 'failed' ||
      c.status === 'missing' ||
      (c.tagged === false && !TAG_NOT_REQUIRED.has(rows[c.index - 1]?.kind ?? '')) ||
      c.payerMatch === false,
  );
  const badIdentity = identities.filter((id) => !id.ownerMatchesAgentWallet);
  process.stdout.write(`${JSON.stringify({ rpc: first.rpcUrl, checks, identities }, null, 2)}\n`);
  if (failed.length > 0) {
    process.stderr.write(`${failed.length} evidence row(s) failed verification\n`);
    process.exitCode = 1;
  }
  if (badIdentity.length > 0) {
    process.stderr.write(`${badIdentity.length} ERC-8004 identity(ies) failed verification\n`);
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
