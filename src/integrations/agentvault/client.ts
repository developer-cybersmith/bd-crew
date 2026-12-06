/**
 * Agent Vault integration — vaulted card checkout + vaulted login.
 *
 * Two primitives, chained on ONE merchant (Proxycurl):
 *   1. checkout — pay for a credit pack on the merchant's normal checkout page
 *      with a card the agent never sees (capped, merchant-allowlisted,
 *      kill-switchable).
 *   2. login    — sign in to the merchant dashboard through the vault to fetch
 *      the API key created by the purchase; the password is swapped at submit
 *      inside the enclave and never reaches this repo.
 *
 * The HTTP shapes below are this repo's local contract. Confirm them against
 * https://docs.agentvault.io and adjust `HttpAgentVault` — the callers do not
 * change. The mock driver exists so the run can be rehearsed with no real card.
 */
import { ExternalError } from '../../lib/errors.ts';
import { optional, required } from '../../lib/env.ts';

export interface CheckoutRequest {
  /** Merchant checkout page, e.g. https://nubela.co/proxycurl/pricing */
  merchantUrl: string;
  planId: string;
  amountUsd: number;
  /** Optional explicit card handle from the vault; otherwise the vault's default. */
  cardId?: string;
}

export interface CheckoutReceipt {
  orderId: string;
  merchant: string;
  amountUsd: number;
  status: 'succeeded';
  receiptUrl?: string;
}

export interface LoginRequest {
  /** Merchant sign-in page. */
  siteUrl: string;
  /** Vault login handle, e.g. "proxycurl". */
  loginId: string;
}

export interface VaultedBrowser {
  sessionId: string;
  /** Fetch a page authenticated by the vaulted session. Cookies stay in the vault. */
  fetchPage(url: string): Promise<string>;
  close(): Promise<void>;
}

export interface AgentVault {
  checkout(request: CheckoutRequest): Promise<CheckoutReceipt>;
  vaultedLogin(request: LoginRequest): Promise<VaultedBrowser>;
}

/** Talks to the Agent Vault API. The card and the password stay in the vault. */
export class HttpAgentVault implements AgentVault {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private async post<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new ExternalError(`Agent Vault ${path} -> ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
    return (await response.json()) as T;
  }

  async checkout(request: CheckoutRequest): Promise<CheckoutReceipt> {
    return this.post<CheckoutReceipt>('/v1/checkout', request);
  }

  async vaultedLogin(request: LoginRequest): Promise<VaultedBrowser> {
    const session = await this.post<{ sessionId: string }>('/v1/login/sessions', request);
    const { sessionId } = session;
    return {
      sessionId,
      fetchPage: async (url: string) => {
        const response = await fetch(`${this.baseUrl}/v1/login/sessions/${sessionId}/fetch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey },
          body: JSON.stringify({ url }),
        });
        if (!response.ok) throw new ExternalError(`vaulted fetch ${url} -> ${response.status}`);
        return response.text();
      },
      close: async () => {
        await fetch(`${this.baseUrl}/v1/login/sessions/${sessionId}`, {
          method: 'DELETE',
          headers: { 'x-api-key': this.apiKey },
        });
      },
    };
  }
}

/**
 * A rehearsal driver. It never touches a real card or a real login: it returns
 * mock identifiers, and any secret-shaped value it emits is a literal
 * placeholder. Use it for dry runs and for the recorded-run rehearsal.
 */
export class MockAgentVault implements AgentVault {
  async checkout(request: CheckoutRequest): Promise<CheckoutReceipt> {
    return {
      orderId: `mock_order_${Date.now().toString(36)}`,
      merchant: new URL(request.merchantUrl).host,
      amountUsd: request.amountUsd,
      status: 'succeeded',
      receiptUrl: `${request.merchantUrl}#mock-receipt`,
    };
  }

  async vaultedLogin(request: LoginRequest): Promise<VaultedBrowser> {
    return {
      sessionId: `mock_session_${Date.now().toString(36)}`,
      fetchPage: async () => '<html><body>mock dashboard (vault mock token, not a real secret)</body></html>',
      close: async () => {},
    };
  }
}

export function agentVaultFromEnv(): AgentVault {
  const baseUrl = optional('AGENT_VAULT_BASE_URL');
  if (!baseUrl) return new MockAgentVault();
  return new HttpAgentVault(baseUrl, required('AGENT_VAULT_API_KEY', 'Agent Vault API key'));
}
