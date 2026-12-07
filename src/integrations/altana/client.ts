/**
 * Altana SDK wiring (https://docs.altana.network/sdk).
 *
 * Altana gives the crew a non-custodial smart account, and gives the Manager a
 * scoped session key: the wallet's owner authorizes a *separate* key to act on
 * the wallet within on-chain-enforced permissions — a per-token spend cap, a
 * call allowlist and an expiry. One transaction revokes it.
 *
 * This file is the OWNER side plus the loader:
 *   - `createOrLoadWallet`     create the smart account once, then reuse it
 *   - `grantManagerSession`    authorize the spending session (cap/allowlist/expiry)
 *   - `approveForX402`         the two approvals a session needs to pay over x402
 *   - `revokeManagerSession`   the one-transaction kill
 *   - `loadLiveSession`        what the agent process needs to start spending
 *
 * Every transaction this client sends carries the ERC-8021 attribution tag: the
 * SDK appends the client's `appCode` (here the entry's `celo_...` code) to every
 * transaction, `altana` first. On-chain Altana spend is therefore tagged even
 * though the crew never builds those transactions by hand.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Address, Hex } from 'viem';
import { ConfigError, ExternalError } from '../../lib/errors.ts';
import { optional } from '../../lib/env.ts';
import { toBaseUnits, type Network, type TokenInfo } from '../../lib/network.ts';

// The SDK is a real dependency; the values are imported lazily so an offline
// rehearsal never loads the wallet stack.
type Sdk = typeof import('@altananetwork/sdk');
let cachedSdk: Sdk | null = null;
async function sdk(): Promise<Sdk> {
  if (!cachedSdk) cachedSdk = await import('@altananetwork/sdk');
  return cachedSdk;
}

export type Client = Awaited<ReturnType<Sdk['createClient']>>;
export type Session = import('@altananetwork/sdk').Session;
export type Signer = import('@altananetwork/sdk').Signer;
export type GrantResult = import('@altananetwork/sdk').GrantSessionResult;
export type RevokeResult = import('@altananetwork/sdk').ClientRevokeSessionResult;
type SerializedSession = import('@altananetwork/sdk').SerializedSession;

// ── Files (all under .state/, which is git-ignored) ───────────────────────────
const STATE_DIR = '.state';
function statePath(name: string): string {
  return resolve(process.cwd(), STATE_DIR, name);
}
const WALLET_FILE = 'altana-wallet.json';
const SESSION_FILE = 'altana-session.json';

export interface StoredWallet {
  address: Address;
  createdAt: string;
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

// ── Client ────────────────────────────────────────────────────────────────────
/**
 * Build the Altana client for one chain. `appCode` is the entry's ERC-8021 code
 * (Altana documents a program-issued `celo_...` code going next to your own, and
 * `altana` is always the first code in the tag).
 */
export async function altanaClient(net: Network): Promise<Client> {
  const { createClient, CELO, CELO_SEPOLIA } = await sdk();
  const code = optional('CELO_ATTRIBUTION_TAG');
  if (code && !/^[a-z0-9_]{1,32}$/.test(code)) {
    throw new ConfigError('CELO_ATTRIBUTION_TAG must match [a-z0-9_]{1,32} to be usable as an Altana appCode');
  }
  return createClient({
    chains: [net.isMainnet ? CELO : CELO_SEPOLIA],
    ...(code ? { appCode: [code] } : {}),
    // The crew registers its own ERC-8004 identities; the SDK must not add a fifth.
    agentIdentity: false,
  });
}

/** The wallet owner's signer. Owner-side only: granting, approvals and revoking. */
export async function ownerSigner(): Promise<Signer> {
  const { signerFromPrivateKey } = await sdk();
  const raw = optional('ALTANA_ADMIN_KEY') ?? optional('AGENT_PRIVATE_KEY');
  if (!raw) {
    throw new ConfigError('set ALTANA_ADMIN_KEY (the wallet owner key) to create, grant or revoke');
  }
  const key = (raw.startsWith('0x') ? raw : `0x${raw}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new ConfigError('ALTANA_ADMIN_KEY is not 32 bytes of hex');
  return signerFromPrivateKey(key);
}

/** The session signer. Agent-side only: whoever holds it can spend within the grant. */
export async function sessionSigner(): Promise<Signer> {
  const { signerFromPrivateKey } = await sdk();
  const raw = optional('ALTANA_SESSION_KEY');
  if (!raw) throw new ConfigError('set ALTANA_SESSION_KEY to the key that was granted the session');
  const key = (raw.startsWith('0x') ? raw : `0x${raw}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new ConfigError('ALTANA_SESSION_KEY is not 32 bytes of hex');
  return signerFromPrivateKey(key);
}

/**
 * Re-provision the smart account on one chain: hand the relay a fresh EIP-7702
 * authorization over the current on-chain nonce.
 *
 * The relay stores the counterfactual account's auth item at wallet-creation
 * time and reuses it on the first intent. When the owner EOA's nonce has moved
 * on since — any transaction between creation and the first intent does that —
 * the relay refuses with "Invalid auth item nonce, expected N, got 0".
 * Re-provisioning is idempotent and fixes the stored item. The provision
 * helpers are internal to the SDK, hence the deep import.
 */
export async function reprovisionWallet(net: Network): Promise<void> {
  const mod = await sdk();
  const sdkNet = net.isMainnet ? mod.CELO : mod.CELO_SEPOLIA;
  // The SDK's package exports block the deep path, so the file is imported by
  // its resolved node_modules location instead.
  const relayUrl = new URL(
    '../../../node_modules/@altananetwork/sdk/dist/internal/relay.js',
    import.meta.url,
  ).href;
  const relay = await import(relayUrl);
  const relayClient = relay.buildRelayClient(sdkNet);
  const plan = relay.planAccountProvisioning(await ownerSigner());
  await relay.provisionAccount(relayClient, plan);
}

/**
 * Create the Manager's smart account once, or reuse the address already on disk.
 * A wallet is an address, not a key: the owner signer stays in the environment.
 */
export async function createOrLoadWallet(client: Client): Promise<{ address: Address; created: boolean }> {
  const path = statePath(WALLET_FILE);
  const stored = readJson<StoredWallet>(path);
  if (stored) return { address: stored.address, created: false };

  const wallet = await client.createWallet({ signer: await ownerSigner() });
  writeJson(path, { address: wallet.address, createdAt: new Date().toISOString() } satisfies StoredWallet);
  return { address: wallet.address, created: true };
}

export function storedWalletAddress(): Address | null {
  return readJson<StoredWallet>(statePath(WALLET_FILE))?.address ?? null;
}

// ── Owner side ────────────────────────────────────────────────────────────────
export interface GrantParams {
  token: TokenInfo;
  /** Total spend allowed under the session, in whole tokens. */
  spendCapUsd: number;
  /** Cap period. The session's expiry bounds the total across periods. */
  period: 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';
  /** Contracts the session key may call. Anything else reverts on-chain. */
  allowlist: Address[];
  expiresAt: Date;
}

/** Authorize the spending session. Returns the live Session (or a failed grant). */
export async function grantManagerSession(
  client: Client,
  net: Network,
  wallet: { address: Address },
  adminSigner: Signer,
  sessionKeySigner: Signer,
  params: GrantParams,
): Promise<GrantResult> {
  const expiry = Math.floor(params.expiresAt.getTime() / 1000);
  return client.grantSession({
    wallet,
    signer: adminSigner,
    chainId: net.chainId,
    // Provide our own session key so it matches ALTANA_SESSION_KEY in the agent's
    // environment. The SDK's default key exists only in this process's memory.
    sessionSigner: sessionKeySigner,
    permissions: {
      calls: params.allowlist.map((to) => ({ to })),
      spend: [
        {
          limit: BigInt(toBaseUnits(String(params.spendCapUsd), params.token)),
          period: params.period,
          token: params.token.address,
        },
      ],
    },
    expiry,
  });
}

/**
 * The two approvals a session needs before it can pay over x402.
 *
 * A smart account accepts a session key's ERC-1271 signature only from a
 * contract approved as a checker for that key, and the permit2 rail also needs
 * the token approved to Permit2. Neither is part of granting; both are
 * owner-signed transactions, so they run once, here.
 */
export async function approveForX402(
  client: Client,
  net: Network,
  wallet: { address: Address },
  adminSigner: Signer,
  session: Session,
  token: TokenInfo,
): Promise<{ checker: Hex[] }> {
  const { PERMIT2_ADDRESS, buildSetCheckerApprovalCall, buildApproveTokenForPermit2Call } = await sdk();
  const hashes: Hex[] = [];

  /** One admin-signed intent per approval, through execute: the execute path
   *  carries the ERC-8021 attribution tag; the SDK's dedicated approve methods
   *  do not. The tag bytes change nothing about the call itself. */
  const runTagged = async (call: { to: Address; value: bigint; data: Hex }): Promise<void> => {
    const result = await client.execute({
      wallet,
      signer: adminSigner,
      calls: [call],
      chainId: net.chainId,
    });
    if (result.transactionHash) hashes.push(result.transactionHash);
    if (result.status === 'FAILED') {
      throw new ExternalError(`approval intent failed: ${result.callsId}`);
    }
  };

  // eip3009 rail: the token contract itself verifies the authorization.
  await runTagged(buildSetCheckerApprovalCall({ wallet: wallet.address, session, checker: token.address, isApproved: true }));
  // permit2 rail: Permit2 verifies, and moves the token with an allowance.
  await runTagged(buildSetCheckerApprovalCall({ wallet: wallet.address, session, checker: PERMIT2_ADDRESS, isApproved: true }));
  // one-time: let Permit2 move the token for this wallet.
  await runTagged(buildApproveTokenForPermit2Call(token.address));
  return { checker: hashes };
}

/** Revoke the session everywhere it lives. One transaction per chain. */
export async function revokeManagerSession(
  client: Client,
  wallet: { address: Address },
  adminSigner: Signer,
  session: Session | Hex,
): Promise<import('@altananetwork/sdk').ClientRevokeSessionResult> {
  return client.revokeSession({ wallet, signer: adminSigner, session });
}

// ── Persistence + load ────────────────────────────────────────────────────────
/** Persist the session WITHOUT key material: `serializeSession` drops it by design. */
export async function saveSession(session: Session): Promise<{ path: string }> {
  const { serializeSession } = await sdk();
  const path = statePath(SESSION_FILE);
  writeJson(path, serializeSession(session));
  return { path };
}

export interface LiveSession {
  session: Session;
  wallet: Address;
}

/** Load the granted session from disk, rebuilt with the session key from the environment. */
export async function loadLiveSession(): Promise<LiveSession | null> {
  const stored = readJson<SerializedSession>(statePath(SESSION_FILE));
  if (!stored) return null;
  const { deserializeSession } = await sdk();
  if (!optional('ALTANA_SESSION_KEY')) {
    throw new ConfigError(
      `a granted session is stored in ${SESSION_FILE} but ALTANA_SESSION_KEY is not set; ` +
        'the session cannot sign without its key',
    );
  }
  const session = deserializeSession(stored, await sessionSigner());
  return { session, wallet: session.walletAddress };
}

export function sessionFilePath(): string {
  return statePath(SESSION_FILE);
}

/** Wrap a relay/chain failure with the fact that nothing was retried. */
export function asAltanaError(err: unknown, what: string): ExternalError {
  return new ExternalError(`${what} failed: ${(err as Error).message}`, { retryable: true });
}
