/**
 * People finder — commercial B2B-enrichment vendor clients.
 *
 * The real path is the vault-paid route in `vault_data.ts` (an Agent Vault vaulted
 * login plus an agent-wallet purchase). The clients here are the direct-key
 * fallback, used when `DATA_VENDOR_API_KEY` is set and no paid Buy route is
 * configured.
 *
 * Providers (`DATA_VENDOR_PROVIDER`):
 *   - `hunter` (default) — Hunter.io Domain Search: people found at a domain, with
 *     a role, an email and often a LinkedIn URL. Simple, documented REST, a free
 *     tier, and a shape that matches this crew's needs.
 *   - `generic` — a thin placeholder REST client for any vendor whose
 *     `company/employee-search` shape matches; point `DATA_VENDOR_BASE_URL` at it.
 *
 * Proxycurl (Nubela) shut down in July 2025 and is not a live vendor. LinkedIn use
 * is read-only research — the crew never messages on LinkedIn.
 */
import { ExternalError } from '../../lib/errors.ts';
import { optional } from '../../lib/env.ts';

export interface Contact {
  name: string;
  title: string;
  company: string;
  domain: string;
  linkedinUrl?: string;
  email?: string;
}

export interface PeopleFinder {
  /**
   * Find people at a company. `company` is the display name, when known: the paid
   * Buy search filters on it, because a LinkedIn people search matches the company
   * name, not the bare domain. Falls back to the domain.
   */
  findPeople(domain: string, roles: string[], company?: string): Promise<Contact[]>;
}

// ── Hunter.io ─────────────────────────────────────────────────────────────────

/** The parts of Hunter's Domain Search response this crew reads. */
export interface HunterEmail {
  value?: string;
  type?: string;
  confidence?: number;
  first_name?: string;
  last_name?: string;
  position?: string;
  seniority?: string;
  department?: string;
  linkedin?: string;
}

export interface HunterDomainSearch {
  data?: { domain?: string; organization?: string; emails?: HunterEmail[] };
  errors?: Array<{ details?: string; id?: string }>;
}

/**
 * Map one Hunter Domain Search payload to contacts, then prefer the ICP roles.
 * Pure, so it is tested without a network call.
 */
export function mapHunterContacts(
  payload: HunterDomainSearch,
  domain: string,
  roles: string[],
): Contact[] {
  const emails = payload.data?.emails ?? [];
  const organization = payload.data?.organization ?? domain;
  const contacts = emails.map((e) => {
    const name = [e.first_name, e.last_name].filter(Boolean).join(' ').trim() || 'unknown';
    return {
      name,
      title: e.position ?? '',
      company: organization,
      domain,
      ...(e.linkedin ? { linkedinUrl: e.linkedin } : {}),
      ...(e.value ? { email: e.value } : {}),
    } satisfies Contact;
  });
  return preferRoles(contacts, roles);
}

/** Keep the contacts whose title matches an ICP role; fall back to the first two. */
export function preferRoles(contacts: Contact[], roles: string[]): Contact[] {
  if (roles.length === 0) return contacts.slice(0, 2);
  const wanted = roles.map((r) => r.toLowerCase());
  const matched = contacts.filter((c) => {
    const title = c.title.toLowerCase();
    return wanted.some((role) => title.includes(role) || role.split(/\s+/).every((w) => title.includes(w) && w.length > 3));
  });
  return (matched.length > 0 ? matched : contacts).slice(0, 4);
}

/** Hunter.io Domain Search client. */
export class HunterClient implements PeopleFinder {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = optional('DATA_VENDOR_BASE_URL') ?? 'https://api.hunter.io/v2',
  ) {}

  async findPeople(domain: string, roles: string[]): Promise<Contact[]> {
    const url = new URL(`${this.baseUrl}/domain-search`);
    url.searchParams.set('domain', domain);
    url.searchParams.set('api_key', this.apiKey);
    url.searchParams.set('limit', '10');
    const response = await fetch(url);
    const body = (await response.json().catch(() => ({}))) as HunterDomainSearch;
    if (!response.ok) {
      const detail = body.errors?.[0]?.details ?? body.errors?.[0]?.id ?? `HTTP ${response.status}`;
      throw new ExternalError(`Hunter domain-search for ${domain} failed: ${detail}`, {
        retryable: response.status >= 500 || response.status === 429,
      });
    }
    return mapHunterContacts(body, domain, roles);
  }
}

// ── Generic vendor placeholder ────────────────────────────────────────────────

/**
 * Thin REST client for a vendor whose `company/employee-search` shape matches.
 * A placeholder contract; adjust the path for the chosen vendor.
 */
export class VendorClient implements PeopleFinder {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = optional('DATA_VENDOR_BASE_URL') ?? 'https://api.example-data-vendor.com',
  ) {}

  private async get<T>(path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const response = await fetch(url, { headers: { authorization: `Bearer ${this.apiKey}` } });
    if (!response.ok) {
      throw new ExternalError(`data vendor ${path} -> ${response.status}: ${(await response.text()).slice(0, 300)}`, {
        retryable: response.status >= 500 || response.status === 429,
      });
    }
    return (await response.json()) as T;
  }

  async findPeople(domain: string, roles: string[]): Promise<Contact[]> {
    type Employee = { full_name?: string; name?: string; occupation?: string; title?: string; linkedin_profile_url?: string };
    const data = await this.get<{ employees?: Employee[]; results?: Employee[] }>('/v2/company/employee-search', {
      company_domain: domain,
      role: roles.join(','),
      enrichment: 'basic',
    });
    const rows = data.employees ?? data.results ?? [];
    return rows.map((row) => ({
      name: row.full_name ?? row.name ?? 'unknown',
      title: row.occupation ?? row.title ?? '',
      company: domain,
      domain,
      ...(row.linkedin_profile_url ? { linkedinUrl: row.linkedin_profile_url } : {}),
    }));
  }
}

/** Pick the configured vendor client, or null when no key is set. */
export function vendorFromEnv(): PeopleFinder | null {
  const key = optional('HUNTER_API_KEY') ?? optional('DATA_VENDOR_API_KEY') ?? optional('PROXYCURL_API_KEY');
  if (!key) return null;
  const provider = (optional('DATA_VENDOR_PROVIDER') ?? 'hunter').toLowerCase();
  return provider === 'generic' ? new VendorClient(key) : new HunterClient(key);
}

/** A rehearsal driver: deterministic, offline, no network. Labelled as mock. */
export class MockPeopleFinder implements PeopleFinder {
  async findPeople(domain: string, roles: string[]): Promise<Contact[]> {
    return roles.slice(0, 2).map((role, i) => ({
      name: `${domain.split('.')[0]} Lead ${i + 1}`,
      title: role,
      company: domain,
      domain,
      email: `lead${i + 1}@${domain}`,
    }));
  }
}
