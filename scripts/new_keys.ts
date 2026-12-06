#!/usr/bin/env tsx
/**
 * new_keys — print fresh, throwaway keys for .env. Writes nothing to disk.
 *
 *   npm run keys:new
 *
 * Prints one key per role, plus its address so you know where to send funds:
 *   AGENT_PRIVATE_KEY        gas + ERC-8004 registration (mainnet CELO)
 *   ALTANA_ADMIN_KEY         the Altana wallet's owner; its address IS the wallet
 *   ALTANA_SESSION_KEY       the key the Manager spends with (agent side)
 *
 * Treat the output as secret: paste it into `.env` only, never into a commit,
 * a chat, or a screenshot. This script makes keys; it does not fund them.
 */
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const roles = ['AGENT_PRIVATE_KEY', 'ALTANA_ADMIN_KEY', 'ALTANA_SESSION_KEY'] as const;

const rows = roles.map((name) => {
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  return { name, address: account.address, privateKey };
});

process.stdout.write('# Fresh keys for .env — copy each line into your .env, then delete this output.\n');
for (const row of rows) {
  process.stdout.write(`\n# ${row.name} — fund this address: ${row.address}\n${row.name}=${row.privateKey}\n`);
}
process.stdout.write(
  '\n# The Altana wallet address equals the ALTANA_ADMIN_KEY address above.\n' +
    '# Send a little CELO (gas + KeyStore fee) and a little USDC (x402 spend) there.\n',
);
