/**
 * Signing wallet and ERC-8021 attribution.
 *
 * The private key is read from the environment only. It is never accepted as an
 * argument and never logged.
 *
 * GOLDEN RULE: an attribution tag cannot be added retroactively. Every
 * transaction the crew sends directly goes through `sendTagged`, which appends
 * the suffix in exactly one place.
 */
import {
  concat,
  createPublicClient,
  createWalletClient,
  http,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { toDataSuffix, verifyTx } from '@celo/attribution-tags';
import { ConfigError } from './errors.ts';
import { optional } from './env.ts';
import { viemChain, type Network } from './network.ts';

/** Load the agent's signing account, or fail with a clear message. */
export function accountFromEnv(): PrivateKeyAccount {
  return accountFromPrivateKey(optional('AGENT_PRIVATE_KEY') ?? optional('CELO_PRIVATE_KEY'));
}

/** Build an account from an explicit hex key string, with a labelled error. */
export function accountFromPrivateKey(raw: string | undefined, label = 'AGENT_PRIVATE_KEY'): PrivateKeyAccount {
  if (!raw) {
    throw new ConfigError(`set ${label} (or CELO_PRIVATE_KEY) to send transactions`);
  }
  const key = (raw.startsWith('0x') ? raw : `0x${raw}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new ConfigError(`${label} is not 32 bytes of hex`);
  }
  return privateKeyToAccount(key);
}

export function agentAddress(): `0x${string}` {
  return accountFromEnv().address;
}

/** The entry's ERC-8021 tag. `null` when unset — which means "do not transact". */
export function attributionCode(): string | null {
  const code = optional('CELO_ATTRIBUTION_TAG');
  if (!code) return null;
  if (!/^[a-z0-9_]{1,32}$/.test(code)) {
    throw new ConfigError('CELO_ATTRIBUTION_TAG must match [a-z0-9_]{1,32} (e.g. celo_ab12cd34)');
  }
  return code;
}

/**
 * Append the attribution suffix to calldata. Never silently tags with nothing:
 * if no tag is configured this throws, so a transaction cannot be sent untagged.
 */
export function appendAttribution(data: Hex = '0x'): Hex {
  const code = attributionCode();
  if (!code) {
    throw new ConfigError('CELO_ATTRIBUTION_TAG is not set — refusing to send an untagged transaction');
  }
  return concat([data, toDataSuffix(code)]);
}

/** The raw suffix bytes, for evidence and for non-viem callers. */
export function dataSuffix(): Hex {
  const code = attributionCode();
  if (!code) throw new ConfigError('CELO_ATTRIBUTION_TAG is not set');
  return toDataSuffix(code);
}

export function publicClient(net: Network): PublicClient {
  return createPublicClient({ chain: viemChain(net), transport: http(net.rpcUrl) });
}

export function walletClient(net: Network): WalletClient {
  const account = accountFromEnv();
  // NOTE: deliberately NOT extended with `withAttribution`. The suffix is applied
  // in `sendTagged` so there is one auditable place it happens.
  return createWalletClient({ account, chain: viemChain(net), transport: http(net.rpcUrl) });
}

/**
 * Send one tagged transaction. `data` is the calldata WITHOUT the suffix; the
 * suffix is appended here. Returns the tx hash.
 */
export async function sendTagged(
  net: Network,
  tx: { to: `0x${string}`; data?: Hex; value?: bigint },
): Promise<Hex> {
  const account = accountFromEnv();
  const client = walletClient(net);
  const tagged = appendAttribution(tx.data ?? '0x');
  return client.sendTransaction({
    account,
    chain: viemChain(net),
    to: tx.to,
    data: tagged,
    ...(tx.value !== undefined ? { value: tx.value } : {}),
  });
}

/** Prove a transaction carries our tag. Returns the codes found (empty if none). */
export async function verifyTag(net: Network, hash: Hex): Promise<string[]> {
  const result = await verifyTx({ client: publicClient(net), hash });
  return (result?.codes ?? []) as string[];
}
