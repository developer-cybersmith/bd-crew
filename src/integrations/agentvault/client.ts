/**
 * Agent Vault integration (https://agentvault.io) — the agent acts on real
 * websites without ever holding a real credential.
 *
 * Two primitives, both driven through the vault's own `@agentvault/playwright`
 * SDK, which substitutes real values inside its proxy browser:
 *
 *   1. `vaultedLogin` — sign in to a vendor's dashboard. The agent fills MOCK
 *      tokens (`av_login_<label>_password_<id>`); the vault swaps in the real
 *      email, password and TOTP code at submit. This is the primitive the Agent
 *      Vault track requires (a sign-in satisfies "acts on a regular website").
 *   2. `pay` — pay a Buy route from the account's agent wallet
 *      (`av_wallet_<userId>`), subject to the agent cards' spending rules. This
 *      is the x402-style onchain payment alongside the web action.
 *
 * The SDK is installed per the Agent Vault dashboard's "Set up your agent" step
 * (it is deliberately not on npm), so it is loaded at runtime and only on the
 * live path. With no `SELF_AGENT_PAY_API_KEY` the offline mock driver is used.
 *
 * Verified against the SDK shipped at
 * https://app.agentvault.io/sdk/agentvault-playwright.tgz (v0.0.1).
 */
import { ConfigError, ExternalError } from '../../lib/errors.ts';
import { optional } from '../../lib/env.ts';

// ── The public surface the crew uses ──────────────────────────────────────────
export interface VaultLoginSummary {
  label: string;
  website?: string;
  hasEmail: boolean;
  hasUsername: boolean;
  hasTotp: boolean;
}

export interface LoginRequest {
  /** The page to sign in on, e.g. https://nubela.co/proxycurl/dashboard */
  siteUrl: string;
  /** The vault login handle, e.g. "proxycurl". Falls back to the only match. */
  loginId: string;
}

export interface VaultedSession {
  /** The login label that was used, for the evidence row. */
  label: string;
  /** Non-sensitive read of the signed-in page (the vault returns booleans, never values). */
  observe(): Promise<Record<string, unknown>>;
  /** The URL the browser ended on. */
  url(): string;
  close(): Promise<void>;
}

export interface PaymentRequest {
  /** A Buy route, e.g. https://gateway.usebuy.ai/v1/social/x/posts/search */
  url: string;
  method?: 'GET' | 'POST';
  body?: string;
  /** The most to pay, in USD, e.g. "0.05". A route that costs more is refused. */
  maxAmountUsd: string;
  token?: string;
}

export interface PaymentReceipt {
  outcome: 'paid' | 'pending' | 'unpaid';
  txHash?: string;
  amount?: string;
  token?: string;
  httpStatus?: number;
  body?: string;
}

export interface AgentVault {
  /** Which of the agent wallet's assets this key may pay from. */
  agentWallet(): Promise<string | null>;
  listLogins(): Promise<VaultLoginSummary[]>;
  vaultedLogin(request: LoginRequest): Promise<VaultedSession>;
  pay(request: PaymentRequest): Promise<PaymentReceipt>;
}

// ── Minimal types for the SDK (not an npm dependency) ─────────────────────────
type SignInFields = Partial<Record<'email' | 'username' | 'password' | 'continue' | 'submit', string>>;

interface AvRouteStep {
  host?: string;
  url?: string;
  action?: string;
  selector?: string;
  note?: string;
}

interface AvSignIn {
  route?: AvRouteStep[];
  fields: SignInFields;
  signedIn?: string;
}

interface AvRecipe {
  id?: string;
  preconditions?: string[];
  signIn?: AvSignIn;
}

interface AvLogin {
  label: string;
  website?: string;
  extraWebsites?: string[];
  hasTotp?: boolean;
  hasEmail?: boolean;
  hasUsername?: boolean;
  tokens: { username?: string; email?: string; password: string; totp?: string };
}

interface AvCatalog {
  logins: AvLogin[];
  wallets?: Array<{ card: string; name: string; network: string; tokens: string[] }>;
  walletNote?: string;
}

interface AvLocator {
  count(): Promise<number>;
  fill(value: string, options?: unknown): Promise<unknown>;
  click(options?: unknown): Promise<unknown>;
  press(key: string): Promise<unknown>;
}

interface AvPage {
  goto(url: string, options?: unknown): Promise<unknown>;
  fill(selector: string, value: string, options?: unknown): Promise<unknown>;
  click(selector: string, options?: unknown): Promise<unknown>;
  press(selector: string, key: string): Promise<unknown>;
  locator(selector: string): AvLocator;
  waitForSelector(selector: string, options?: unknown): Promise<unknown>;
  url(): string;
  observe(): Promise<Record<string, unknown>>;
}

interface AvBrowser {
  newPage(): Promise<AvPage>;
  close(): Promise<void>;
}

interface AvSdk {
  chromium: { launch(options?: unknown): Promise<AvBrowser> };
  listTokens(options?: unknown): Promise<AvCatalog>;
  tokensForUrl(url: string, options?: unknown): Promise<{ logins: AvLogin[]; relatedLogins?: AvLogin[] }>;
  recipesForUrl(url: string, options?: unknown): Promise<{ merchant: AvRecipe | null; signup: AvRecipe | null }>;
  payRequest(options: {
    card: string;
    url: string;
    method?: 'GET' | 'POST';
    body?: unknown;
    maxAmount: string;
    token?: string;
  }): Promise<{ outcome: 'paid' | 'pending' | 'unpaid'; txHash?: string; amount?: string; token?: string; httpStatus?: number; body?: string }>;
}

// A variable specifier: the SDK is installed from the dashboard's own URL, so it
// must not be a hard dependency of this repo.
const AV_SPECIFIER: string = '@agentvault/playwright';

async function loadSdk(): Promise<AvSdk> {
  try {
    return (await import(AV_SPECIFIER)) as unknown as AvSdk;
  } catch (err) {
    throw new ConfigError(
      `@agentvault/playwright is not installed. Run the install command from your Agent Vault ` +
        `dashboard's "Set up your agent" step, then retry (${(err as Error).message})`,
    );
  }
}

const SELECTOR_TIMEOUT_MS = 5_000;

/** True when the selector matches at least one visible element right now. */
async function isVisible(page: AvPage, selector: string): Promise<boolean> {
  try {
    await page.waitForSelector(selector, { state: 'visible', timeout: SELECTOR_TIMEOUT_MS });
    return true;
  } catch {
    return false;
  }
}

/**
 * Walk the recipe's sign-in route (navigate, click "Sign in", dismiss a region
 * gate) up to the form. Steps the registry marks `manual` are skipped: the
 * vault fills the fields, the crew does not type anything.
 */
async function walkRoute(page: AvPage, route: AvRouteStep[] | undefined): Promise<void> {
  for (const step of route ?? []) {
    try {
      if (step.url) await page.goto(step.url);
      else if (step.selector && (step.action === 'click' || step.action === 'wait')) {
        await page.click(step.selector);
      }
    } catch {
      // A route hint that no longer matches is not fatal: the form fill below
      // either finds its fields or reports a clear error.
    }
  }
}

/**
 * Fill and submit the sign-in form.
 *
 * Handles the two shapes the vault documents: a single-page form, and an
 * identifier-first form (no password field until the identifier is submitted).
 * Only mock tokens are filled; the real values never enter this process.
 */
async function fillAndSubmitSignIn(page: AvPage, signIn: AvSignIn, login: AvLogin): Promise<void> {
  const fields = signIn.fields;
  const identifierSelector = fields.username ?? fields.email;
  const identifierToken = fields.username ? login.tokens.username : login.tokens.email;

  const passwordVisibleAlready = fields.password ? await isVisible(page, fields.password) : false;

  if (!passwordVisibleAlready && identifierSelector && identifierToken) {
    await page.fill(identifierSelector, identifierToken);
    if (fields.continue) await page.click(fields.continue);
    else await page.press(identifierSelector, 'Enter');
  }

  if (fields.password) {
    await page.waitForSelector(fields.password, { state: 'visible', timeout: 15_000 });
    await page.fill(fields.password, login.tokens.password);
  }

  if (fields.submit) await page.click(fields.submit);
  else if (fields.password) await page.press(fields.password, 'Enter');

  if (signIn.signedIn) await page.waitForSelector(signIn.signedIn, { timeout: 30_000 });
}

/** The live driver: the vault's proxy browser plus its agent-wallet payment route. */
export class SdkAgentVault implements AgentVault {
  async agentWallet(): Promise<string | null> {
    const sdk = await loadSdk();
    const catalog = await sdk.listTokens();
    const wallet = catalog.wallets?.[0];
    if (!wallet) {
      throw new ExternalError(
        `the vault has no agent wallet to pay from${catalog.walletNote ? ` — ${catalog.walletNote}` : ''}`,
      );
    }
    return wallet.card;
  }

  async listLogins(): Promise<VaultLoginSummary[]> {
    const sdk = await loadSdk();
    const catalog = await sdk.listTokens();
    return catalog.logins.map((login) => ({
      label: login.label,
      ...(login.website ? { website: login.website } : {}),
      hasEmail: Boolean(login.hasEmail),
      hasUsername: Boolean(login.hasUsername),
      hasTotp: Boolean(login.hasTotp),
    }));
  }

  async vaultedLogin(request: LoginRequest): Promise<VaultedSession> {
    const sdk = await loadSdk();
    const { logins, relatedLogins } = await sdk.tokensForUrl(request.siteUrl);
    const login =
      logins.find((l) => l.label === request.loginId) ??
      logins.find((l) => l.website && request.siteUrl.includes(l.website)) ??
      logins[0];

    if (!login) {
      const hint = relatedLogins?.length
        ? `the vault holds a login on a sibling host (${relatedLogins.map((l) => l.website).join(', ')}) — navigate there and retry`
        : `add a login for ${new URL(request.siteUrl).host} in the Agent Vault dashboard`;
      throw new ExternalError(`the vault has no login for ${request.siteUrl} (${request.loginId}): ${hint}`);
    }

    const { merchant, signup } = await sdk.recipesForUrl(request.siteUrl);
    const recipe = merchant?.signIn ?? signup?.signIn;
    if (!recipe) {
      throw new ExternalError(
        `the agent vault registry has no sign-in recipe for ${new URL(request.siteUrl).host}; ` +
          'a recipe (or its contribution) is what makes the fill possible',
      );
    }

    const browser = await sdk.chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(request.siteUrl);
      await walkRoute(page, recipe.route);
      await fillAndSubmitSignIn(page, recipe, login);
      return {
        label: login.label,
        observe: () => page.observe(),
        url: () => page.url(),
        close: () => browser.close(),
      };
    } catch (err) {
      await browser.close();
      throw new ExternalError(`vaulted login to ${request.siteUrl} failed: ${(err as Error).message}`, {
        retryable: true,
      });
    }
  }

  async pay(request: PaymentRequest): Promise<PaymentReceipt> {
    const sdk = await loadSdk();
    const card = await this.agentWallet();
    if (!card) throw new ExternalError('the vault has no agent wallet to pay from');
    try {
      const result = await sdk.payRequest({
        card,
        url: request.url,
        method: request.method ?? 'GET',
        ...(request.body ? { body: request.body } : {}),
        maxAmount: request.maxAmountUsd,
        ...(request.token ? { token: request.token } : {}),
      });
      return {
        outcome: result.outcome,
        ...(result.txHash ? { txHash: result.txHash } : {}),
        ...(result.amount ? { amount: result.amount } : {}),
        ...(result.token ? { token: result.token } : {}),
        ...(result.httpStatus !== undefined ? { httpStatus: result.httpStatus } : {}),
        ...(result.body ? { body: result.body } : {}),
      };
    } catch (err) {
      // A refusal carries its own code on the error; surface it without inventing one.
      throw new ExternalError(`Agent Vault payment to ${request.url} was refused: ${(err as Error).message}`);
    }
  }
}

/**
 * The rehearsal driver. It performs no browser action and no payment: it returns
 * labelled stand-ins so the run can be executed with no vault account. Any value
 * it emits is a literal placeholder, never a credential.
 */
export class MockAgentVault implements AgentVault {
  async agentWallet(): Promise<string | null> {
    return 'av_wallet_mock';
  }

  async listLogins(): Promise<VaultLoginSummary[]> {
    return [{ label: 'proxycurl', website: 'nubela.co', hasEmail: true, hasUsername: false, hasTotp: false }];
  }

  async vaultedLogin(request: LoginRequest): Promise<VaultedSession> {
    return {
      label: request.loginId,
      observe: async () => ({ mock: true, note: 'offline rehearsal: no browser was launched' }),
      url: () => request.siteUrl,
      close: async () => {},
    };
  }

  async pay(request: PaymentRequest): Promise<PaymentReceipt> {
    return {
      outcome: 'paid',
      txHash: undefined,
      amount: request.maxAmountUsd,
      token: request.token ?? 'USDC',
      httpStatus: 200,
      body: JSON.stringify({ mock: true, note: 'offline rehearsal: no payment was sent' }),
    };
  }
}

/**
 * The live driver when the vault is configured, the offline mock otherwise.
 * `SELF_AGENT_PAY_API_KEY` is the SDK's own variable, so the SDK reads the other
 * two (`..._PROXY_URL`, `..._API_URL`) itself.
 */
export function agentVaultFromEnv(): AgentVault {
  if (optional('SELF_AGENT_PAY_API_KEY')) return new SdkAgentVault();
  return new MockAgentVault();
}
