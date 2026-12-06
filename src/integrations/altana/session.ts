/**
 * The Manager's spending authority.
 *
 * One port, two drivers:
 *   - `OnchainSession` — the real thing. The session key signs; Altana's account
 *     contract enforces the cap, the allowlist and the expiry on-chain, and the
 *     SDK's own check refuses an over-cap x402 payment before it is signed.
 *   - `LocalSession` — the offline rehearsal. Same interface, a local policy
 *     mirror and no chain calls, so the whole flow can run with no wallet.
 *
 * The local pre-check runs FIRST in both drivers. It is cheap and it is what the
 * demo shows when the agent hits its limit: a refusal that costs no gas, before
 * anything is signed. The on-chain check remains the authority.
 */
import { encodeFunctionData, erc20Abi, keccak256, toHex } from 'viem';
import type { Address, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ConfigError, PolicyError } from '../../lib/errors.ts';
import { list, number, optional } from '../../lib/env.ts';
import { Logger } from '../../lib/log.ts';
import { resolveNetwork, resolveToken, toBaseUnits, type Network, type TokenInfo } from '../../lib/network.ts';
import {
  loadLiveSession,
  revokeManagerSession,
  ownerSigner,
  altanaClient,
  type Client,
  type LiveSession,
} from './client.ts';

export type SessionMode = 'onchain' | 'local';

export interface SessionPolicy {
  token: TokenInfo;
  /** Total spend allowed under this session, in USD. */
  spendCapUsd: number;
  /** Contracts the session key may call. Anything else is refused. */
  allowlist: Address[];
  /** The session dies at this instant. */
  expiresAt: Date;
}

export interface SessionStatus {
  /** The wallet the session can act on. */
  address: Address;
  token: string;
  spendCapUsd: number;
  spentUsd: number;
  remainingUsd: number;
  expiresAt: string;
  expired: boolean;
  allowlist: string[];
  mode: SessionMode;
}

export interface SpendResult {
  txHash?: string;
}

/** A paid x402 response, reduced to what the crew records. */
export interface PaidResponse {
  status: number;
  body: string;
  contentType: string | null;
  /** The settlement transaction, when the response carried one. */
  txHash?: string;
}

/** The port the rest of the crew spends through. */
export interface AltanaSpend {
  readonly mode: SessionMode;
  readonly address: Address;
  /** True when the limits are enforced on-chain by Altana, not only by this process. */
  readonly onchain: boolean;
  status(): SessionStatus;
  /** Refuse a spend that breaks the cap, the allowlist or the expiry. Spends nothing. */
  check(to: Address, amountUsd: number): void;
  /** One on-chain stablecoin transfer under the session. */
  transfer(to: Address, amountUsd: number): Promise<SpendResult>;
  /** One x402 purchase paid from the session. */
  payX402(url: string, init?: RequestInit): Promise<PaidResponse>;
  /** Revoke the session in one transaction. Owner-side; needs ALTANA_ADMIN_KEY. */
  killSwitch(): Promise<SpendResult>;
}

function decodeBase64Json(value: string | null): unknown {
  if (!value) return undefined;
  try {
    return JSON.parse(Buffer.from(value, 'base64').toString('utf8'));
  } catch {
    return undefined;
  }
}

/** Shared policy checks. Both drivers use these so they refuse identically. */
abstract class ScopedSession implements AltanaSpend {
  protected spentUsd = 0;
  abstract readonly mode: SessionMode;
  abstract readonly address: Address;

  get onchain(): boolean {
    return this.mode === 'onchain';
  }

  protected abstract readonly policy: SessionPolicy;

  check(to: Address, amountUsd: number): void {
    if (Date.now() >= this.policy.expiresAt.getTime()) {
      throw new PolicyError(`session expired at ${this.policy.expiresAt.toISOString()}`);
    }
    const allowed = this.policy.allowlist.some((a) => a.toLowerCase() === to.toLowerCase());
    if (!allowed) {
      throw new PolicyError(`refused: ${to} is not on the session allowlist`);
    }
    if (amountUsd > this.remainingUsd) {
      throw new PolicyError(
        `refused: $${amountUsd} exceeds the session cap — $${this.remainingUsd} of $${this.policy.spendCapUsd} left`,
      );
    }
  }

  get remainingUsd(): number {
    return Math.round((this.policy.spendCapUsd - this.spentUsd) * 1e6) / 1e6;
  }

  status(): SessionStatus {
    return {
      address: this.address,
      token: this.policy.token.symbol,
      spendCapUsd: this.policy.spendCapUsd,
      spentUsd: this.spentUsd,
      remainingUsd: this.remainingUsd,
      expiresAt: this.policy.expiresAt.toISOString(),
      expired: Date.now() >= this.policy.expiresAt.getTime(),
      allowlist: this.policy.allowlist,
      mode: this.mode,
    };
  }

  protected baseUnits(amountUsd: number): bigint {
    return BigInt(toBaseUnits(String(amountUsd), this.policy.token));
  }

  abstract transfer(to: Address, amountUsd: number): Promise<SpendResult>;
  abstract payX402(url: string, init?: RequestInit): Promise<PaidResponse>;
  abstract killSwitch(): Promise<SpendResult>;
}

/**
 * The real driver. The session key signs through the Altana relay; the account
 * contract is what enforces the grant.
 */
export class OnchainSession extends ScopedSession {
  readonly mode: SessionMode = 'onchain';

  constructor(
    private readonly client: Client,
    private readonly net: Network,
    private readonly live: LiveSession,
    protected readonly policy: SessionPolicy,
  ) {
    super();
  }

  get address(): Address {
    return this.live.wallet;
  }

  /** One ERC-20 transfer, inside the granted call allowlist and spend cap. */
  async transfer(to: Address, amountUsd: number): Promise<SpendResult> {
    this.check(to, amountUsd);
    const data = encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [to, this.baseUnits(amountUsd)],
    });
    const result = await this.client.execute({
      session: this.live.session,
      chainId: this.net.chainId,
      calls: { to: this.policy.token.address, data },
    });
    if (result.status === 'FAILED') {
      throw new PolicyError('the session\'s transfer was rejected (relay status FAILED)');
    }
    this.spentUsd += amountUsd;
    return result.transactionHash ? { txHash: result.transactionHash } : {};
  }

  /**
   * Pay an x402 endpoint from the session. The SDK signs the authorization with
   * the session key and refuses before signing when the payment breaks the
   * session's spend cap (`checkSpendCap`) or is missing one of the two approvals
   * the account needs (`checkApprovals`).
   */
  async payX402(url: string, init?: RequestInit): Promise<PaidResponse> {
    const response = await this.client.fetchWithX402({
      session: this.live.session,
      url,
      ...(init ? { init } : {}),
      checkApprovals: true,
      checkSpendCap: true,
    });
    const settlement = decodeBase64Json(response.headers.get('x-payment-response')) as
      | { transaction?: string; txHash?: string; amount?: string }
      | undefined;
    const txHash = settlement?.transaction ?? settlement?.txHash;
    return {
      status: response.status,
      body: (await response.text()).slice(0, 8000),
      contentType: response.headers.get('content-type'),
      ...(txHash ? { txHash } : {}),
    };
  }

  /** The one-transaction kill. Needs the wallet owner key, not the session key. */
  async killSwitch(): Promise<SpendResult> {
    const result = await revokeManagerSession(this.client, { address: this.address }, await ownerSigner(), this.live.session);
    if (result.status !== 'revoked') {
      throw new PolicyError(
        `revocation reported ${result.status}: ${result.legs
          .filter((leg) => leg.status === 'FAILED')
          .map((leg) => `${leg.chainId}/${leg.kind} ${leg.reason ?? ''}`.trim())
          .join('; ') || 'no failed leg named'}`,
      );
    }
    return result.transactionHash ? { txHash: result.transactionHash } : {};
  }
}

/**
 * The offline driver: a local mirror of the grant. Every method is a pure
 * pre-check or a labelled stand-in; nothing is signed and nothing is sent.
 */
export class LocalSession extends ScopedSession {
  readonly mode: SessionMode = 'local';

  constructor(
    protected readonly policy: SessionPolicy,
    private readonly account: ReturnType<typeof privateKeyToAccount>,
  ) {
    super();
  }

  get address(): Address {
    return this.account.address;
  }

  async transfer(to: Address, amountUsd: number): Promise<SpendResult> {
    this.check(to, amountUsd);
    this.spentUsd += amountUsd;
    return {};
  }

  async payX402(): Promise<PaidResponse> {
    throw new PolicyError(
      'the offline session cannot pay over x402 — run with no session to use the plain x402 buyer, ' +
        'or grant a real Altana session (scripts/10_altana_setup.ts) and set ALTANA_SESSION_KEY',
    );
  }

  async killSwitch(): Promise<SpendResult> {
    throw new PolicyError('the offline session has no on-chain grant to revoke');
  }
}

/**
 * The rehearsal key. It has no on-chain authority: it exists only so the offline
 * run has a stable address to print. Derived from a fixed string, so a rehearsal
 * cohort is reproducible, and never funding anything.
 */
const REHEARSAL_SESSION_KEY = keccak256(toHex('bd-crew/offline-rehearsal/session-key/v1'));
const log = new Logger('altana');

/** Build the local (offline) session from env. Runs with zero config for a rehearsal. */
export function localSessionFromEnv(net: Network = resolveNetwork()): LocalSession {
  const declaredKey = optional('ALTANA_SESSION_KEY');
  const privateKey = (declaredKey ? (declaredKey.startsWith('0x') ? declaredKey : `0x${declaredKey}`) : REHEARSAL_SESSION_KEY) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new ConfigError('ALTANA_SESSION_KEY is not 32 bytes of hex');
  const account = privateKeyToAccount(privateKey);
  if (!declaredKey) {
    log.warn('no ALTANA_SESSION_KEY: using the offline rehearsal session (no on-chain authority)', {
      address: account.address,
    });
  }

  const declared = optional('ALTANA_WALLET_ADDRESS');
  if (declared && declared.toLowerCase() !== account.address.toLowerCase()) {
    throw new ConfigError(
      `ALTANA_WALLET_ADDRESS (${declared}) does not match the session key's address (${account.address})`,
    );
  }

  const token = resolveToken(optional('ALTANA_TOKEN') ?? 'USDC', net);
  const allowlist = list('ALTANA_ALLOWLIST', [token.address]) as Address[];
  if (!allowlist.some((a) => a.toLowerCase() === token.address.toLowerCase())) allowlist.push(token.address);

  return new LocalSession(
    { token, spendCapUsd: number('ALTANA_SPEND_CAP_USD', 25), allowlist, expiresAt: resolveExpiry() },
    account,
  );
}

function resolveExpiry(): Date {
  const raw = optional('ALTANA_EXPIRES_AT');
  const expiresAt = raw ? new Date(raw) : new Date(Date.now() + 48 * 3600_000);
  if (Number.isNaN(expiresAt.getTime())) throw new ConfigError('ALTANA_EXPIRES_AT is not a valid date');
  return expiresAt;
}

/**
 * The spending session, preferring the real one.
 *
 * A granted session on disk (`scripts/10_altana_setup.ts` writes it) plus
 * `ALTANA_SESSION_KEY` in the environment selects the on-chain driver; anything
 * else falls back to the offline mirror so the flow still runs end to end.
 */
export async function altanaFromEnv(net: Network = resolveNetwork()): Promise<AltanaSpend> {
  const live = optional('ALTANA_SESSION_KEY') ? await loadLiveSession() : null;
  if (live) {
    const client = await altanaClient(net);
    const spend = live.session.permissions.spend?.[0];
    const token = spend?.token ? resolveToken(spend.token, net) : resolveToken(optional('ALTANA_TOKEN') ?? 'USDC', net);
    const calls = (live.session.permissions.calls ?? [])
      .map((c) => ('to' in c ? c.to : undefined))
      .filter((to): to is Address => Boolean(to));
    return new OnchainSession(client, net, live, {
      token,
      spendCapUsd: spend ? Number(spend.limit) / 10 ** token.decimals : 0,
      allowlist: calls.length ? calls : [token.address],
      expiresAt: new Date(live.session.expiry * 1000),
    });
  }
  return localSessionFromEnv(net);
}
