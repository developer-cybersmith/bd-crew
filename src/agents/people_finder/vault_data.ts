/**
 * The vault-paid people finder.
 *
 * This is what makes the Agent Vault central to the job, not a side-show. Two
 * vault primitives must both succeed before a single contact exists:
 *
 *   1. `vaultedLogin` — the crew signs in to the data vendor's dashboard. The
 *      vault substitutes the real email, password and TOTP; the crew holds none
 *      of them. The vault returns a non-secret session handle.
 *   2. `pay` — the crew buys the contacts from the vendor's paid route with the
 *      vault's agent wallet, a card the crew never sees, presenting the session
 *      handle. The vendor scopes the contacts to that authenticated account.
 *
 * So remove the vault and the crew has no session handle and no card: the vendor
 * refuses the data. The data path is the vault, not a wrapper around it.
 *
 * The crew only ever holds a mock card handle (`av_wallet_<userId>`) and the
 * non-secret session handle — never a card, a key or a password.
 */
import { ExternalError } from '../../lib/errors.ts';
import type { AgentVault } from '../../integrations/agentvault/client.ts';
import type { Contact, PeopleFinder } from './proxycurl.ts';

export interface VaultDataPurchase {
  what: string;
  amountUsd: number;
  txHash?: string;
  url: string;
}

export interface VaultDataOptions {
  /** The Buy route that returns the contact data, e.g. https://gateway.usebuy.ai/v1/people/find */
  route: string;
  /** The most this crew may pay for one domain's data, in USD. */
  maxAmountUsd: string;
  token?: string;
  /**
   * The live vault session handle from `vaultedLogin`. Required: the vendor scopes
   * the contacts to the authenticated account, so a purchase without it is refused.
   */
  sessionHandle: string;
  /** Called once per paid call, so the cohort report can list what was bought. */
  onPurchase?: (purchase: VaultDataPurchase) => void;
}

export class VaultPaidPeopleFinder implements PeopleFinder {
  constructor(
    private readonly vault: AgentVault,
    private readonly options: VaultDataOptions,
  ) {}

  async findPeople(domain: string, roles: string[]): Promise<Contact[]> {
    if (!this.options.sessionHandle) {
      throw new ExternalError(
        'no vault session handle: the vendor scopes contacts to the authenticated account. ' +
          'Sign in through the Agent Vault before buying data.',
      );
    }
    const receipt = await this.vault.pay({
      url: this.options.route,
      method: 'POST',
      // The vendor reads `account` to scope the answer to the signed-in account.
      body: JSON.stringify({ domain, roles, account: this.options.sessionHandle }),
      maxAmountUsd: this.options.maxAmountUsd,
      ...(this.options.token ? { token: this.options.token } : {}),
    });

    if (receipt.outcome !== 'paid') {
      const reason = receipt.message ? `: ${receipt.message}` : '';
      throw new ExternalError(
        `the paid data route for ${domain} did not settle (${receipt.outcome}${reason})`,
        { retryable: true },
      );
    }

    const contacts = parseContacts(receipt.body);
    this.options.onPurchase?.({
      what: `Agent Vault wallet payment — contact data for ${domain}`,
      amountUsd: Number(receipt.amount ?? this.options.maxAmountUsd),
      ...(receipt.txHash ? { txHash: receipt.txHash } : {}),
      url: this.options.route,
    });
    return contacts;
  }
}

/** Read contacts out of a paid route's body: `{ contacts: [...] }` or a bare array. */
export function parseContacts(body?: string): Contact[] {
  if (!body) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new ExternalError('the paid data route returned a non-JSON body', { retryable: false });
  }
  const rows = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { contacts?: unknown }).contacts)
      ? (parsed as { contacts: unknown[] }).contacts
      : [];
  return rows.map((raw) => {
    const row = raw as Record<string, unknown>;
    const domain = String(row.domain ?? row.company ?? '');
    return {
      name: String(row.name ?? row.full_name ?? 'unknown'),
      title: String(row.title ?? row.occupation ?? ''),
      company: String(row.company ?? domain),
      domain,
      ...(row.linkedinUrl ? { linkedinUrl: String(row.linkedinUrl) } : {}),
      ...(row.email ? { email: String(row.email) } : {}),
    } satisfies Contact;
  });
}
