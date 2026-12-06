#!/usr/bin/env tsx
/**
 * 11 — the Altana kill switch, end to end.
 *
 *   npm run altana:kill
 *
 * One narrated pass that shows the whole spending-authority story:
 *   1. the session's cap refuses an over-cap spend locally, before anything signs,
 *   2. the call allowlist refuses an address that was never granted,
 *   3. one transaction revokes the session (needs ALTANA_ADMIN_KEY),
 *   4. a spend after the revocation is refused by the account contract itself.
 *
 * Offline it explains that there is no on-chain grant to kill. Live, it records
 * the revocation hash to the evidence ledger.
 */
import { loadEnv } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { recordEvidence } from '../src/lib/evidence.ts';
import { explorerTx, resolveNetwork } from '../src/lib/network.ts';
import { altanaFromEnv } from '../src/integrations/altana/session.ts';

const log = new Logger('killswitch');
const DEAD = '0x000000000000000000000000000000000000dEaD' as const;

async function main(): Promise<void> {
  loadEnv();
  const net = resolveNetwork();
  const session = await altanaFromEnv(net);
  const status = session.status();

  process.stdout.write(
    `${JSON.stringify(
      {
        mode: session.mode,
        onchain: session.onchain,
        wallet: status.address,
        token: status.token,
        spendCapUsd: status.spendCapUsd,
        remainingUsd: status.remainingUsd,
        expiresAt: status.expiresAt,
      },
      null,
      2,
    )}\n`,
  );

  if (session.mode !== 'onchain') {
    log.warn('no on-chain session to kill', { reason: 'no ALTANA_SESSION_KEY or .state/altana-session.json' });
    process.stdout.write('offline rehearsal: there is no on-chain grant to revoke. Grant one, then run this again.\n');
    return;
  }

  const token = (status.allowlist[0] ?? status.address) as `0x${string}`;

  // 1. The cap refuses an over-cap spend locally, before anything is signed.
  try {
    await session.transfer(token, status.spendCapUsd + 1);
    process.stdout.write('UNEXPECTED: an over-cap spend was allowed\n');
    process.exitCode = 1;
  } catch (err) {
    process.stdout.write(`cap refused an over-cap spend (no gas spent): ${(err as Error).message}\n`);
  }

  // 2. The allowlist refuses an address that was never granted.
  try {
    await session.transfer(DEAD, 0.01);
    process.stdout.write('UNEXPECTED: an off-allowlist spend was allowed\n');
    process.exitCode = 1;
  } catch (err) {
    process.stdout.write(`allowlist refused a foreign address: ${(err as Error).message}\n`);
  }

  // 3. One transaction kills the session everywhere it lives.
  const killed = await session.killSwitch();
  process.stdout.write(`session revoked in one transaction: ${killed.txHash ?? '(no hash returned)'}\n`);
  if (killed.txHash) {
    recordEvidence({
      claim: 'Altana kill switch — one transaction revoked the Manager spending authority',
      kind: 'altana-revocation',
      txHash: killed.txHash,
      url: explorerTx(net, killed.txHash),
      note: 'the account contract refuses the session key from confirmation; the crew cannot spend again',
    });
  }

  // 4. A spend after revocation is refused by the account, not by this process.
  try {
    await session.transfer(token, 0.01);
    log.warn('a post-revocation transfer did not throw; confirm the account state on Celo');
  } catch (err) {
    process.stdout.write(`post-revocation spend refused by the account: ${(err as Error).message}\n`);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
