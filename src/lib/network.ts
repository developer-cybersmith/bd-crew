/**
 * One place for every chain constant. Wrong addresses cost money, so nothing
 * else in the repo hardcodes a token, a registry or a facilitator URL.
 *
 * Sources: docs/reference/celo-mainnet-notes.md and the x402 Celo skill
 * (the asset table is authoritative for EIP-712 domain names).
 */
import { celo, celoSepolia } from 'viem/chains';
import type { Chain } from 'viem';
import { ConfigError } from './errors.ts';

export type NetworkName = 'mainnet' | 'testnet';

export interface Network {
  name: NetworkName;
  caip2: string;
  chainId: number;
  rpcUrl: string;
  explorer: string;
  isMainnet: boolean;
}

/** ERC-20 assets, with the EIP-712 domain a seller must advertise for each. */
export interface TokenInfo {
  symbol: string;
  address: `0x${string}`;
  decimals: number;
  /** EIP-712 domain name. Not always the symbol (USDT signs as `Tether USD`). */
  domainName: string;
  domainVersion: string;
  transfer: 'eip3009' | 'permit2';
}

export const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3' as const;

export const NETWORKS: Record<NetworkName, Network> = {
  mainnet: {
    name: 'mainnet',
    caip2: 'eip155:42220',
    chainId: 42220,
    rpcUrl: process.env.CELO_RPC_URL_MAINNET ?? 'https://forno.celo.org',
    explorer: 'https://celoscan.io',
    isMainnet: true,
  },
  testnet: {
    name: 'testnet',
    caip2: 'eip155:11142220',
    chainId: 11142220,
    rpcUrl: process.env.CELO_RPC_URL_TESTNET ?? 'https://forno.celo-sepolia.celo-testnet.org',
    explorer: 'https://celo-sepolia.blockscout.com',
    isMainnet: false,
  },
};

export const IDENTITY_REGISTRY: Record<NetworkName, `0x${string}`> = {
  mainnet: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
  testnet: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
};

export const REPUTATION_REGISTRY: Record<NetworkName, `0x${string}`> = {
  mainnet: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
  testnet: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
};

export const X402_FACILITATOR: Record<NetworkName, string> = {
  mainnet: 'https://api.x402.celo.org',
  testnet: 'https://api.x402.sepolia.celo.org',
};

export const TOKENS: Record<NetworkName, Record<string, TokenInfo>> = {
  mainnet: {
    USDC: { symbol: 'USDC', address: '0xcebA9300f2b948710d2653dD7B07f33A8B32118C', decimals: 6, domainName: 'USDC', domainVersion: '2', transfer: 'eip3009' },
    USDT: { symbol: 'USDT', address: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', decimals: 6, domainName: 'Tether USD', domainVersion: '1', transfer: 'eip3009' },
    USAT: { symbol: 'USAT', address: '0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771', decimals: 6, domainName: 'Tether America USD', domainVersion: '1', transfer: 'eip3009' },
    cNGN: { symbol: 'cNGN', address: '0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f', decimals: 6, domainName: 'cNGN', domainVersion: '1', transfer: 'permit2' },
  },
  testnet: {
    USDC: { symbol: 'USDC', address: '0x01C5C0122039549AD1493B8220cABEdD739BC44E', decimals: 6, domainName: 'USDC', domainVersion: '2', transfer: 'eip3009' },
  },
};

/** The network every module uses unless a call or env overrides it. Mainnet by default. */
export function resolveNetwork(explicit?: string): Network {
  const name = String(explicit ?? process.env.CELO_NETWORK ?? 'mainnet').toLowerCase();
  if (name !== 'mainnet' && name !== 'testnet') {
    throw new ConfigError(`network must be "mainnet" or "testnet", got ${JSON.stringify(name)}`);
  }
  return NETWORKS[name];
}

export function viemChain(net: Network): Chain {
  return net.isMainnet ? celo : celoSepolia;
}

/** Resolve a symbol (case-insensitive) or a 0x address to a token entry. */
export function resolveToken(symbolOrAddress: string, net: Network): TokenInfo {
  const value = String(symbolOrAddress ?? '').trim();
  const table = TOKENS[net.name];
  const bySymbol = Object.values(table).find((t) => t.symbol.toLowerCase() === value.toLowerCase());
  if (bySymbol) return bySymbol;
  if (/^0x[0-9a-fA-F]{40}$/.test(value)) {
    const lower = value.toLowerCase();
    const byAddress = Object.values(table).find((t) => t.address.toLowerCase() === lower);
    if (byAddress) return byAddress;
    // Unknown but well-formed: assume 6 decimals and refuse to guess the domain.
    return { symbol: value, address: value as `0x${string}`, decimals: 6, domainName: '', domainVersion: '', transfer: 'eip3009' };
  }
  throw new ConfigError(`unknown token ${JSON.stringify(value)} on ${net.name}; pass a 0x address or one of ${Object.keys(table).join(', ')}`);
}

/** Convert a whole-token amount (e.g. "0.01") to base units at the token's decimals. */
export function toBaseUnits(amount: string, token: TokenInfo): string {
  const [whole = '0', frac = ''] = amount.split('.');
  const padded = (frac + '0'.repeat(token.decimals)).slice(0, token.decimals);
  const combined = `${whole}${padded}`.replace(/^0+(?=\d)/, '');
  return combined || '0';
}

export function explorerTx(net: Network, hash: string): string {
  return `${net.explorer}/tx/${hash}`;
}

export function explorerAddress(net: Network, address: string): string {
  return `${net.explorer}/address/${address}`;
}

export function scan8004(agentId: string | number | bigint): string {
  return `https://8004scan.io/agents/celo/${agentId}`;
}
