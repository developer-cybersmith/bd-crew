/**
 * Altana session-key wallet client (the Manager's spending authority).
 *
 * A session key is a separate signing key whose authority is scoped ON-CHAIN by
 * Altana's Keystore: a per-token spend cap, a contract allowlist, and an expiry.
 * A session that passes its cap or calls something off the list reverts before
 * it executes; one transaction revokes it. Altana holds no keys.
 *
 * This module is the agent side of that: it signs with the session key, and it
 * mirrors the policy locally so a disallowed spend fails fast and free, before
 * anything reaches the chain. The on-chain check is the real one; this one is
 * the cheap one that runs first.
 *
 * The on-chain grant/revoke calls are Altana's SDK surface (https://altana.network/).
 * They are marked below and injected, so this file has no hidden network calls.
 */
import { encodeFunctionData, erc20Abi, type Hex } from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { ConfigError, PolicyError } from '../../lib/errors.ts';
import { list, number, optional, required } from '../../lib/env.ts';
import { resolveNetwork, resolveToken, type Network, type TokenInfo } from '../../lib/network.ts';
import { publicClient, appendAttribution } from '../../lib/wallet.ts';

export interface SessionPolicy {
  token: TokenInfo;
  /** Total spend allowed under this session, in USD. */
  spendCapUsd: number;
  /** Contracts the session key may call. Anything else is refused. */
  allowlist: `0x${string}`[];
  /** The session dies at this instant. */
  expiresAt: Date;
}

export interface SessionStatus {
  address: `0x${string}`;
  token: string;
  spendCapUsd: number;
  spentUsd: number;
  remainingUsd: number;
  expiresAt: string;
  expired: boolean;
  allowlist: string[];
}

/** Local policy mirror. Every method here is a pure pre-check; nothing spends. */
export class AltanaSession {
  private spentUsd = 0;

  constructor(
    readonly policy: SessionPolicy,
    private readonly account: PrivateKeyAccount,
    private readonly net: Network,
  ) {}

  get address(): `0x${string}` {
    return this.account.address;
  }

  /** Refuse a spend that breaks the cap, the allowlist or the expiry. */
  check(to: `0x${string}`, amountUsd: number): void {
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
      address: this.account.address,
      token: this.policy.token.symbol,
      spendCapUsd: this.policy.spendCapUsd,
      spentUsd: this.spentUsd,
      remainingUsd: this.remainingUsd,
      expiresAt: this.policy.expiresAt.toISOString(),
      expired: Date.now() >= this.policy.expiresAt.getTime(),
      allowlist: this.policy.allowlist,
    };
  }

  /**
   * Send one ERC-20 transfer under the session key, after the policy check.
   *
   * The transfer calldata carries the ERC-8021 attribution tag: session spends
   * are non-x402 spends, and the brief requires every such tx to be tagged. The
   * suffix rides after the ABI arguments, which ERC-20 ignores.
   */
  async transfer(to: `0x${string}`, amountUsd: number): Promise<Hex> {
    this.check(to, amountUsd);
    const base = this.toBaseUnits(amountUsd);
    const body = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, base] });
    const data = appendAttribution(body);
    const { createWalletClient, http } = await import('viem');
    const { viemChain } = await import('../../lib/network.ts');
    const wallet = createWalletClient({ account: this.account, chain: viemChain(this.net), transport: http(this.net.rpcUrl) });
    const hash = await wallet.sendTransaction({
      account: this.account,
      chain: viemChain(this.net),
      to: this.policy.token.address,
      data,
    });
    this.spentUsd += amountUsd;
    return hash;
  }

  /** Whether an ERC-20 call target is reachable at all under this session. */
  canCall(to: `0x${string}`): boolean {
    return this.policy.allowlist.some((a) => a.toLowerCase() === to.toLowerCase());
  }

  private toBaseUnits(amountUsd: number): bigint {
    const scaled = BigInt(Math.round(amountUsd * 10 ** this.policy.token.decimals));
    return scaled;
  }

  /** Best-effort read of the session wallet's token balance. */
  async balance(): Promise<bigint> {
    return publicClient(this.net).readContract({
      address: this.policy.token.address,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [this.account.address],
    }) as Promise<bigint>;
  }
}

/**
 * Revocation hook. The one-transaction revoke is an Altana SDK call made by the
 * wallet owner. Inject it when the SDK is wired; until then it is explicit.
 */
export type RevokeSession = (sessionAddress: `0x${string}`) => Promise<Hex>;

/**
 * Build the session from env. The allowlist must contain the token contract and
 * the x402 facilitator path's targets; the cap and expiry are Ravi's grant.
 */
export function altanaFromEnv(net: Network = resolveNetwork()): AltanaSession {
  const key = required('ALTANA_SESSION_KEY', 'the session private key Altana issued for the Manager');
  const privateKey = (key.startsWith('0x') ? key : `0x${key}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new ConfigError('ALTANA_SESSION_KEY is not 32 bytes of hex');
  const account = privateKeyToAccount(privateKey);

  const declaredAddress = optional('ALTANA_WALLET_ADDRESS');
  if (declaredAddress && declaredAddress.toLowerCase() !== account.address.toLowerCase()) {
    throw new ConfigError(
      `ALTANA_WALLET_ADDRESS (${declaredAddress}) does not match the session key's address (${account.address})`,
    );
  }

  const token = resolveToken(optional('ALTANA_TOKEN') ?? 'USDC', net);
  const allowlist = list('ALTANA_ALLOWLIST', [token.address]) as `0x${string}`[];
  if (!allowlist.some((a) => a.toLowerCase() === token.address.toLowerCase())) {
    allowlist.push(token.address);
  }

  const expiresRaw = optional('ALTANA_EXPIRES_AT');
  const expiresAt = expiresRaw ? new Date(expiresRaw) : new Date(Date.now() + 48 * 3600_000);
  if (Number.isNaN(expiresAt.getTime())) throw new ConfigError('ALTANA_EXPIRES_AT is not a valid date');

  return new AltanaSession(
    { token, spendCapUsd: number('ALTANA_SPEND_CAP_USD', 25), allowlist, expiresAt },
    account,
    net,
  );
}
