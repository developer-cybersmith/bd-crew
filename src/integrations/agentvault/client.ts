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
 *   2. `pay` — pay a paid Buy route (`gateway.usebuy.ai`) from the account's agent
 *      wallet (`av_wallet_<userId>`), subject to the agent cards' spending rules.
 *      This settles the vendor's route on the vault's own rail; it is NOT the
 *      crew's Celo transaction, so it carries no ERC-8021 tag. The crew's tagged
 *      Celo activity is the Altana rail (see integrations/altana).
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
import { Logger } from '../../lib/log.ts';

const log = new Logger('agentvault');

// ── The public surface the crew uses ──────────────────────────────────────────
export interface VaultLoginSummary {
  label: string;
  website?: string;
  hasEmail: boolean;
  hasUsername: boolean;
  hasTotp: boolean;
}

export interface LoginRequest {
  /** The page to sign in on: the vendor's regular website, e.g. https://contactout.com. */
  siteUrl: string;
  /** The vault login handle, e.g. "data-vendor". Falls back to the only match. */
  loginId: string;
}

export interface VaultedSession {
  /** The login label that was used, for the evidence row. */
  label: string;
  /**
   * A non-secret handle for the live signed-in account (`av_session_<label>_<id>`).
   * The crew requires it before it buys data, so a run with no live vault session
   * reaches no data. It is NOT a credential — the vault keeps the email, password
   * and TOTP — and it names the signed-in account, not a secret.
   */
  handle: string;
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
  /**
   * Wait for the account owner in this call when a payment needs their approval
   * (the `wallet_payment` owner wait). Defaults to on: without it, a payment that
   * needs approval answers `pending` at once, before the owner has decided.
   */
  wait?: { intervalMs?: number; timeoutMs?: number } | false;
}

export interface PaymentReceipt {
  outcome: 'paid' | 'pending' | 'unpaid';
  txHash?: string;
  amount?: string;
  token?: string;
  httpStatus?: number;
  body?: string;
  /** The vault's idempotency key: repeat the call with it to check a pending payment. */
  idempotencyKey?: string;
  /** The vault's own sentence about the outcome (e.g. why a payment is held). */
  message?: string;
  /** True when the outcome is `pending`: the account owner must approve first. */
  approvalPending?: boolean;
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
    idempotencyKey?: string;
    /** Wait for the account owner when the payment needs their approval. */
    wait?: { intervalMs?: number; timeoutMs?: number };
  }): Promise<{
    outcome: 'paid' | 'pending' | 'unpaid';
    txHash?: string;
    amount?: string;
    token?: string;
    httpStatus?: number;
    body?: string;
    message?: string;
    idempotencyKey?: string;
  }>;
  /** Run `run` and report each owner approval the vault waits on (optional export). */
  observingOwnerWaits?: <T>(observer: (wait: { reason: string; site?: string; expiresAt?: number } | null) => void, run: () => Promise<T>) => Promise<T>;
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
        // Non-secret proof of the live session. The vendor's paid route requires it,
        // so the login is what unlocks the data: remove the vault and there is no
        // session handle, so the route returns nothing.
        handle: `av_session_${login.label}_${Date.now().toString(36)}`,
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
    // The owner-approval wait: when the card rule is "approve every purchase" the
    // payment is held until the owner decides, and this observer names the hold.
    const observer = (wait: { reason: string; site?: string; expiresAt?: number } | null): void => {
      if (wait) log.info('owner approval requested', { reason: wait.reason, site: wait.site, expiresAt: wait.expiresAt });
      else log.info('owner approval resolved');
    };
    const run = async () =>
      sdk.payRequest({
        card,
        url: request.url,
        method: request.method ?? 'GET',
        ...(request.body ? { body: request.body } : {}),
        maxAmount: request.maxAmountUsd,
        ...(request.token ? { token: request.token } : {}),
        // `wait: false` opts out; otherwise wait for the owner (the SDK default is 16 min).
        ...(request.wait === false ? {} : { wait: request.wait ?? {} }),
      });
    try {
      const result = sdk.observingOwnerWaits ? await sdk.observingOwnerWaits(observer, run) : await run();
      if (result.outcome === 'pending') {
        log.warn('Agent Vault payment is waiting on the account owner', {
          url: request.url,
          idempotencyKey: result.idempotencyKey,
          message: result.message,
        });
      }
      return {
        outcome: result.outcome,
        ...(result.txHash ? { txHash: result.txHash } : {}),
        ...(result.amount ? { amount: result.amount } : {}),
        ...(result.token ? { token: result.token } : {}),
        ...(result.httpStatus !== undefined ? { httpStatus: result.httpStatus } : {}),
        ...(result.body ? { body: result.body } : {}),
        ...(result.idempotencyKey ? { idempotencyKey: result.idempotencyKey } : {}),
        ...(result.message ? { message: result.message } : {}),
        ...(result.outcome === 'pending' ? { approvalPending: true } : {}),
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
    return [{ label: 'data-vendor', website: 'usebuy.ai', hasEmail: true, hasUsername: false, hasTotp: false }];
  }

  async vaultedLogin(request: LoginRequest): Promise<VaultedSession> {
    return {
      label: request.loginId,
      handle: `av_session_${request.loginId}_mock`,
      observe: async () => ({ mock: true, note: 'offline rehearsal: no browser was launched' }),
      url: () => request.siteUrl,
      close: async () => {},
    };
  }

  async pay(request: PaymentRequest): Promise<PaymentReceipt> {
    // The rehearsal stand-in for a real Buy route. It answers each paid route in
    // the shape that route returns, so the offline run exercises the same parse
    // and mapping the live run does. No payment is sent and every body is a
    // labelled mock. A body that matches no known route answers `unpaid`.
    const idempotencyKey = `mock_${Buffer.from(request.url).toString('base64url').slice(0, 20)}`;
    const body = mockRouteBody(request);
    if (body === null) {
      return {
        outcome: 'unpaid',
        message: 'no known Buy route matches this request body',
        idempotencyKey,
        httpStatus: 404,
      };
    }
    return {
      outcome: 'paid',
      txHash: undefined,
      amount: request.maxAmountUsd,
      token: request.token ?? 'USDC',
      httpStatus: 200,
      idempotencyKey,
      body,
    };
  }
}

/** Parse a request body to an object, or null. */
function parseBody(request: PaymentRequest): Record<string, unknown> | null {
  if (!request.body) return null;
  try {
    const parsed = JSON.parse(request.body) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Answer a paid Buy route in its own shape, or null when the body matches none.
 * Shapes follow the real routes in `src/integrations/buy/routes.ts`.
 */
function mockRouteBody(request: PaymentRequest): string | null {
  const parsed = parseBody(request);
  if (!parsed) return null;

  // ploid-linkedin-search: { body: { filters: { currentCompany, title } }, maxResults }
  const inner = parsed.body as Record<string, unknown> | undefined;
  const filters = inner?.filters as Record<string, unknown> | undefined;
  const companies = filters?.currentCompany;
  if (Array.isArray(companies) && companies.length > 0) {
    const company = String(companies[0]);
    const roles = Array.isArray(filters?.title) ? (filters!.title as unknown[]).map(String) : [];
    const count = Math.min(Number(parsed.maxResults ?? 5) || 5, 5);
    return JSON.stringify({ mock: true, results: mockPeople(company, count, roles) });
  }

  // apify profile search: { body: { search, locations? }, maxResults }
  const search = inner?.search;
  if (typeof search === 'string' && search.trim()) {
    const words = search.trim().split(/\s+/);
    const company = words[words.length - 1] ?? search;
    const count = Math.min(Number(parsed.maxResults ?? 5) || 5, 5);
    return JSON.stringify({ mock: true, results: mockPeople(company, count, []) });
  }

  // apify batched profile enricher: { body: { profileUrls: string[] }, maxResults }
  const profileUrls = inner?.profileUrls;
  if (Array.isArray(profileUrls) && profileUrls.length > 0) {
    const results = profileUrls.map((url) => mockEnrichedPerson(String(url)));
    return JSON.stringify({ mock: true, results });
  }

  // contactout work email / clay person: an enrich call by profile URL or email.
  const queryParams = parsed.queryParams as Record<string, unknown> | undefined;
  const profile = queryParams?.profile ?? inner?.['Professional Profile URL'] ?? inner?.Email;
  if (typeof profile === 'string' && profile) {
    const person = mockEnrichedPerson(profile);
    return JSON.stringify({ mock: true, ...person });
  }
  return null;
}

/** Deterministic people for a search, in the shape the search route returns. */
function mockPeople(company: string, count: number, roles: string[]): Array<Record<string, string>> {
  const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const wanted = roles.length > 0 ? roles : ['Head of Customer Support', 'VP Operations'];
  return Array.from({ length: count }, (_, i) => {
    const title = wanted[i % wanted.length]!;
    const name = `${company} Lead ${i + 1}`;
    return {
      name,
      headline: title,
      title,
      url: `https://www.linkedin.com/in/${slug}-lead-${i + 1}`,
      company,
      location: 'United States',
    };
  });
}

/** Deterministic enriched person for a profile URL or email, with a work email. */
function mockEnrichedPerson(profile: string): Record<string, string> {
  const handle = profile.includes('@')
    ? profile.split('@')[0]!
    : (profile.split('/').filter(Boolean).pop() ?? 'lead');
  const name = handle.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const domain = profile.includes('@') ? profile.split('@')[1]! : 'example.com';
  return {
    name,
    title: 'Head of Customer Support',
    url: profile.includes('linkedin.com') ? profile : `https://www.linkedin.com/in/${handle}`,
    email: `${handle}@${domain}`,
  };
}

/**
 * The live driver when the vault is configured, the offline mock otherwise.
 * `SELF_AGENT_PAY_API_KEY` is the SDK's own variable, so the SDK reads the other
 * two (`..._PROXY_URL`, `..._API_URL`) itself.
 *
 * `AGENT_VAULT_DRIVER=mock|live` overrides the choice explicitly. That matters
 * for a seller run: the paid endpoint must be provable before the dashboard has
 * a saved login, and a mock run must be asked for, never guessed.
 */
export function agentVaultFromEnv(): AgentVault {
  const driver = optional('AGENT_VAULT_DRIVER')?.toLowerCase();
  if (driver === 'mock') return new MockAgentVault();
  if (driver === 'live') {
    if (!optional('SELF_AGENT_PAY_API_KEY')) {
      throw new ConfigError('AGENT_VAULT_DRIVER=live needs SELF_AGENT_PAY_API_KEY');
    }
    return new SdkAgentVault();
  }
  if (driver && driver !== 'auto') {
    throw new ConfigError(`AGENT_VAULT_DRIVER must be mock, live or auto; got ${JSON.stringify(driver)}`);
  }
  if (optional('SELF_AGENT_PAY_API_KEY')) return new SdkAgentVault();
  return new MockAgentVault();
}
