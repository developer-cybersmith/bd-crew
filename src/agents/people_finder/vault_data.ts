/**
 * The vault-paid people finder — employee enrichment over real Buy routes.
 *
 * The crew finds people the same way a paid data vendor serves them: it buys the
 * data from Buy's x402 routes. The crew holds no funds, card or key, so it cannot
 * settle a 402 without the Agent Vault: remove the vault and the route returns
 * nothing.
 *
 * Two paid steps (see `src/integrations/buy/routes.ts` for the route schemas):
 *
 *   1. Search — `ploid-linkedin-search` finds the people at the company, filtered
 *      to the ICP roles. One paid call per company. With no people (or on failure)
 *      the crew falls through to a second search route, e.g. the Apify profile
 *      search, and prefers the company match client-side.
 *   2. Enrich — one paid call per person to add the work email
 *      (`contactout-v1-linkedin-enrich-work-email`), or the cheaper `clay-person`
 *      for profile and work history only. Any person it misses is filled in by a
 *      second enrich route, e.g. the batched Apify profile enricher (up to 10
 *      profiles in one paid call), so a single vendor outage does not lose the run.
 *
 * The vaulted login is the crew's other precondition: the crew refuses to buy
 * without a live vault session handle, so a run with no vault cannot reach the
 * data at all.
 */
import { ConfigError, ExternalError, PolicyError } from '../../lib/errors.ts';
import type { AgentVault } from '../../integrations/agentvault/client.ts';
import { parseEnrichedPeople, parseEnrichedPerson, parsePeopleSearch, routeVendor, type BuyPerson } from '../../integrations/buy/routes.ts';
import type { Contact, PeopleFinder } from './vendor.ts';

export interface VaultDataPurchase {
  what: string;
  amountUsd: number;
  txHash?: string;
  url: string;
  /** The underlying vendor that served the route (`ploid`, `contactout`, …). */
  vendor: string;
  /** Which paid step this call belongs to. */
  phase: 'search' | 'enrich';
  /** True when this call used the second vendor route, not the primary one. */
  fallback: boolean;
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
  /** True when this is the second vendor route, run only after the first yields no people. */
  fallback?: boolean;
}

/** The paid enrich step: one call per person, or one call per batch of people. */
export interface VaultEnrichStep {
  route: string;
  /** The most one paid call may cost, in USD (the batch tier's price for a batch route). */
  maxAmountUsd: string;
  /** Build the paid request body for one profile URL (a per-call route). */
  build?: (profileUrl: string) => unknown;
  /**
   * Build a batched paid request for up to `batchSize` profile URLs (a batched
   * route, e.g. Buy's Apify profile enricher). Cheaper per person than one call
   * each, and the fallback when the per-call route is unavailable.
   */
  buildBatch?: (profileUrls: string[]) => unknown;
  /** The most profiles one paid call may include (batched routes only). */
  batchSize?: number;
  /** True when this is the second vendor route, run only for the people the first missed. */
  fallback?: boolean;
}

export interface VaultDataOptions {
  search: VaultSearchStep;
  /** A second paid search route, tried when the first returns no people or fails. */
  fallbackSearch?: VaultSearchStep;
  /** Omitted skips enrichment and returns the search's own fields. */
  enrich?: VaultEnrichStep;
  /**
   * A second enrich route, tried for each person the first could not enrich. Make
   * it a batched route (`buildBatch`) to fill the remaining emails in one paid call
   * per batch, at a lower price.
   */
  fallbackEnrich?: VaultEnrichStep;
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
    const enriched = await this.enrichAll(people);
    return enriched.map((p) => toContact(domain, p));
  }

  /** Run the paid search, falling through to the fallback route. */
  private async searchAt(company: string, roles: string[]): Promise<BuyPerson[]> {
    const steps = [this.options.search, this.options.fallbackSearch].filter(
      (s): s is VaultSearchStep => Boolean(s),
    );
    let lastError: unknown;
    let index = 0;
    for (const step of steps) {
      try {
        const bodyText = await this.paid(
          step.route,
          step.build(company, roles),
          step.maxAmountUsd,
          `Buy route — people search at ${company} via ${routeVendor(step.route)} (up to ${step.maxResults})`,
          'search',
          index > 0 || (step.fallback ?? false),
        );
        const people = parsePeopleSearch(bodyText);
        if (people.length > 0) return preferCompany(people, company);
      } catch (err) {
        // A local budget/limit refusal is not a vendor miss: stop the run, do not
        // fall through to the second vendor route (that would hide the refusal).
        if (err instanceof PolicyError) throw err;
        lastError = err; // try the next search route
      }
      index += 1;
    }
    if (lastError) throw lastError;
    return [];
  }

  /** Apply each enrich step in turn to the people still missing an email. */
  private async enrichAll(people: BuyPerson[]): Promise<BuyPerson[]> {
    const steps = [this.options.enrich, this.options.fallbackEnrich].filter(
      (s): s is VaultEnrichStep => Boolean(s),
    );
    let current = people;
    let index = 0;
    for (const step of steps) {
      if (!current.some((p) => p.linkedinUrl && !p.email)) break;
      const fallback = index > 0 || (step.fallback ?? false);
      current =
        step.buildBatch && (step.batchSize ?? 1) > 1
          ? await this.applyBatch(current, step, fallback)
          : await this.applyPerPerson(current, step, fallback);
      index += 1;
    }
    return current;
  }

  /** One paid enrich call per person, for the people still missing an email. */
  private async applyPerPerson(people: BuyPerson[], step: VaultEnrichStep, fallback: boolean): Promise<BuyPerson[]> {
    if (!step.build) return people;
    const out = [...people];
    for (let i = 0; i < out.length; i++) {
      const person = out[i]!;
      if (!person.linkedinUrl || person.email) continue;
      try {
        const bodyText = await this.paid(
          step.route,
          step.build(person.linkedinUrl),
          step.maxAmountUsd,
          `Buy route — enrich ${person.linkedinUrl} via ${routeVendor(step.route)}`,
          'enrich',
          fallback,
        );
        out[i] = mergePerson(person, parseEnrichedPerson(bodyText));
      } catch (err) {
        if (err instanceof PolicyError) throw err; // a local limit stops the run
        // One person's enrichment failing must not lose the search result, and must
        // not lose the money already spent on the search. Keep the search fields;
        // the next enrich step may still fill them.
      }
    }
    return out;
  }

  /** One paid call per batch of profile URLs, for the people still missing an email. */
  private async applyBatch(people: BuyPerson[], step: VaultEnrichStep, fallback: boolean): Promise<BuyPerson[]> {
    if (!step.buildBatch) return people;
    const size = step.batchSize ?? 1;
    const out = [...people];
    const targets = out
      .map((person, index) => ({ person, index }))
      .filter(({ person }) => person.linkedinUrl && !person.email);
    for (let i = 0; i < targets.length; i += size) {
      const group = targets.slice(i, i + size);
      const urls = group.map(({ person }) => person.linkedinUrl!);
      try {
        const bodyText = await this.paid(
          step.route,
          step.buildBatch(urls),
          step.maxAmountUsd,
          `Buy route — batch enrich ${urls.length} profile(s) via ${routeVendor(step.route)}`,
          'enrich',
          fallback,
        );
        const results = parseEnrichedPeople(bodyText);
        group.forEach(({ person, index }, j) => {
          const byUrl = person.linkedinUrl
            ? results.find((r) => r.linkedinUrl && normalizeUrl(r.linkedinUrl) === normalizeUrl(person.linkedinUrl!))
            : undefined;
          const match = byUrl ?? results[j];
          if (match) out[index] = mergePerson(person, match);
        });
      } catch (err) {
        if (err instanceof PolicyError) throw err; // a local limit stops the run
        // Keep the search fields for this batch; the run continues.
      }
    }
    return out;
  }

  /** Pay one Buy route from the vault's agent wallet and return its body. */
  private async paid(
    url: string,
    body: unknown,
    maxAmountUsd: string,
    what: string,
    phase: 'search' | 'enrich',
    fallback = false,
  ): Promise<string | undefined> {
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
      vendor: routeVendor(url),
      phase,
      fallback,
    });
    return receipt.body;
  }
}

/** A URL key for matching a batch's results back to the people that asked for them. */
function normalizeUrl(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

/** Keep the search fields when an enrich result leaves a field empty. */
export function mergePerson(base: BuyPerson, extra: BuyPerson | undefined): BuyPerson {
  if (!extra) return base;
  const out: BuyPerson = { ...base };
  if (extra.name && extra.name !== 'unknown') out.name = extra.name;
  if (extra.title) out.title = extra.title;
  if (extra.linkedinUrl) out.linkedinUrl = extra.linkedinUrl;
  if (extra.company) out.company = extra.company;
  if (extra.location) out.location = extra.location;
  if (extra.email) out.email = extra.email;
  return out;
}

/**
 * Prefer the people whose company matches the target. A keyword search route can
 * return people at other companies; this keeps the right ones. If none match, the
 * whole list is kept, because a partial answer beats an empty one.
 */
export function preferCompany(people: BuyPerson[], company: string): BuyPerson[] {
  const target = company.trim().toLowerCase();
  if (!target) return people;
  const matched = people.filter((p) => (p.company ?? '').toLowerCase().includes(target));
  return matched.length > 0 ? matched : people;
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
