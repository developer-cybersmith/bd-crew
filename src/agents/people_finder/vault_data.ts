/**
 * The vault-paid people finder — employee enrichment over real Buy routes.
 *
 * The crew finds people the same way a paid data vendor serves them: it buys the
 * data from Buy's x402 routes, and only the Agent Vault agent wallet can pay. The
 * crew holds no funds, no card and no key, so the payment gate is the vault itself:
 * remove the vault and the 402 is never settled, so the route returns nothing.
 *
 * Two paid steps (see `src/integrations/buy/routes.ts` for the route schemas):
 *
 *   1. Search — `ploid-linkedin-search` finds the people at the company, filtered
 *      to the ICP roles. One paid call per company.
 *   2. Enrich — one paid call per person to add the work email
 *      (`contactout-v1-linkedin-enrich-work-email`), or the cheaper `clay-person`
 *      for profile and work history only.
 *
 * The vaulted login is the crew's other precondition: the crew refuses to buy
 * without a live vault session handle, so a run with no vault cannot reach the
 * data at all.
 */
import { ConfigError, ExternalError } from '../../lib/errors.ts';
import type { AgentVault } from '../../integrations/agentvault/client.ts';
import { parseEnrichedPerson, parsePeopleSearch, type BuyPerson } from '../../integrations/buy/routes.ts';
import type { Contact, PeopleFinder } from './vendor.ts';

export interface VaultDataPurchase {
  what: string;
  amountUsd: number;
  txHash?: string;
  url: string;
}

/** The paid search step: a company and roles in, people out. */
export interface VaultSearchStep {
  route: string;
  /** The most the search may cost, in USD, for its `maxResults` tier. */
  maxAmountUsd: string;
  /** 1, 5 or 10 — the tier the request asks for and pays for. */
  maxResults: number;
  /** Build the paid request body for the search route. Pure. */
  build: (company: string, roles: string[]) => unknown;
}

/** The paid enrich step: one call per person, by profile URL. */
export interface VaultEnrichStep {
  route: string;
  /** The most one enrich call may cost, in USD. */
  maxAmountUsd: string;
  /** Build the paid request body for one profile URL. Pure. */
  build: (profileUrl: string) => unknown;
}

export interface VaultDataOptions {
  search: VaultSearchStep;
  /** Omitted skips enrichment and returns the search's own fields. */
  enrich?: VaultEnrichStep;
  token?: string;
  /**
   * The live vault session handle from `vaultedLogin`. Required: the crew refuses
   * to buy without a live vault session, so a run with no vault session reaches no
   * data. The handle is non-secret — it names the signed-in account, not a
   * credential.
   */
  sessionHandle: string;
  /** Called once per paid call, so the report can list and budget each purchase. */
  onPurchase?: (purchase: VaultDataPurchase) => void;
}

export class VaultPaidPeopleFinder implements PeopleFinder {
  constructor(
    private readonly vault: AgentVault,
    private readonly options: VaultDataOptions,
  ) {
    if (!options.search.route) throw new ConfigError('the people finder needs a paid search route');
  }

  async findPeople(domain: string, roles: string[], company?: string): Promise<Contact[]> {
    if (!this.options.sessionHandle) {
      throw new ExternalError(
        'no vault session handle: the crew buys data only with a live Agent Vault session. ' +
          'Sign in through the Agent Vault before buying data.',
      );
    }
    const target = company?.trim() || domain;
    const people = await this.searchAt(target, roles);
    if (!this.options.enrich) return people.map((p) => toContact(domain, p));

    const contacts: Contact[] = [];
    for (const person of people) {
      if (!person.linkedinUrl) {
        contacts.push(toContact(domain, person));
        continue;
      }
      try {
        const enriched = await this.enrichPerson(person.linkedinUrl);
        contacts.push(toContact(domain, { ...person, ...(enriched ?? {}) }));
      } catch {
        // One person's enrichment failing must not lose the search result, and must
        // not lose the money already spent on the search. Keep the search fields.
        contacts.push(toContact(domain, person));
      }
    }
    return contacts;
  }

  private async searchAt(company: string, roles: string[]): Promise<BuyPerson[]> {
    const { search } = this.options;
    const body = search.build(company, roles);
    const bodyText = await this.paid(
      search.route,
      body,
      search.maxAmountUsd,
      `Buy route — people search at ${company} (up to ${search.maxResults})`,
    );
    return parsePeopleSearch(bodyText);
  }

  private async enrichPerson(profileUrl: string): Promise<BuyPerson | undefined> {
    const enrich = this.options.enrich;
    if (!enrich) return undefined;
    const bodyText = await this.paid(
      enrich.route,
      enrich.build(profileUrl),
      enrich.maxAmountUsd,
      `Buy route — enrich ${profileUrl}`,
    );
    return parseEnrichedPerson(bodyText);
  }

  /** Pay one Buy route from the vault's agent wallet and return its body. */
  private async paid(url: string, body: unknown, maxAmountUsd: string, what: string): Promise<string | undefined> {
    const receipt = await this.vault.pay({
      url,
      method: 'POST',
      body: JSON.stringify(body),
      maxAmountUsd,
      ...(this.options.token ? { token: this.options.token } : {}),
    });
    if (receipt.outcome !== 'paid') {
      const reason = receipt.message ? `: ${receipt.message}` : '';
      throw new ExternalError(`the paid route ${url} did not settle (${receipt.outcome}${reason})`, {
        retryable: true,
      });
    }
    this.options.onPurchase?.({
      what,
      amountUsd: Number(receipt.amount ?? maxAmountUsd),
      ...(receipt.txHash ? { txHash: receipt.txHash } : {}),
      url,
    });
    return receipt.body;
  }
}

/** Map a Buy person to the crew's contact shape. */
export function toContact(domain: string, person: BuyPerson): Contact {
  return {
    name: person.name,
    title: person.title,
    company: person.company ?? domain,
    domain,
    ...(person.linkedinUrl ? { linkedinUrl: person.linkedinUrl } : {}),
    ...(person.email ? { email: person.email } : {}),
  };
}

/**
 * Read contacts out of an unknown route body: `{ contacts: [...] }` or a bare
 * array. Kept for the generic vendor client and its tests.
 */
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
