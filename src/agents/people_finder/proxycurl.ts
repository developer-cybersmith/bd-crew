/**
 * People finder — Proxycurl client.
 *
 * The key is never committed and never pasted in long-term. It arrives at
 * runtime one of two ways:
 *   1. the Agent Vault vaulted login to the Proxycurl dashboard (the real path
 *      in the run), or
 *   2. PROXYCURL_API_KEY in the environment (rehearsal only).
 *
 * LinkedIn use is read-only research. The crew never messages on LinkedIn.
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
  findPeople(domain: string, roles: string[]): Promise<Contact[]>;
}

const DEFAULT_BASE = 'https://nubela.co/proxycurl/api';

/**
 * Thin REST client. Endpoint shapes follow Proxycurl's public API; confirm the
 * exact paths against their docs and adjust here — callers do not change.
 */
export class ProxycurlClient implements PeopleFinder {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = DEFAULT_BASE,
  ) {}

  private async get<T>(path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const response = await fetch(url, { headers: { authorization: `Bearer ${this.apiKey}` } });
    if (!response.ok) {
      throw new ExternalError(`Proxycurl ${path} -> ${response.status}: ${(await response.text()).slice(0, 300)}`, {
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

/** A rehearsal driver: deterministic, offline, no LinkedIn traffic. */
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

export function peopleFinderFromEnv(): PeopleFinder {
  const key = optional('PROXYCURL_API_KEY');
  return key ? new ProxycurlClient(key) : new MockPeopleFinder();
}
