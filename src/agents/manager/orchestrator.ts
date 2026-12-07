/**
 * Manager — the orchestrator. It owns the money and it never sends outreach.
 *
 * The two sponsors' money rails are deliberately split, and each is the only way
 * its half of the flow can happen:
 *
 *   - Agent Vault (vault rail): it signs in to the data vendor's regular website
 *     and holds the wallet that pays Buy's x402 data routes. The crew signs in
 *     without holding the password and pays without holding funds, a card or a key.
 *     Remove it and there is no session handle and no wallet: the crew cannot settle
 *     the 402, so the data is never served.
 *   - Altana session (wallet rail): the on-chain spending authority. The account
 *     contract enforces its cap, allowlist and expiry on every transaction the
 *     Altana wallet signs (the x402 inference payments and any transfer). The
 *     crew's local budget guard mirrors that cap. Remove the session and the crew
 *     cannot spend on-chain at all, and the client's cap no longer exists.
 *
 * Both the local budget guard (mirroring the session cap) and the session's own
 * on-chain check run before anything is spent. The chain is the authority for the
 * wallet rail; the local guard only mirrors it for the vault's off-chain data call.
 *
 * Interface (per agents/manager/README.md):
 *   runCohort(icp, limit)  -> cohort id + delivered artifacts
 *   approveDraft(id)       -> marks a draft approved for a human to send
 *   rejectDraft(id)        -> marks a draft rejected
 *
 * The Manager never sends outreach. It hands approved drafts to a human.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigError } from '../../lib/errors.ts';
import { number, optional } from '../../lib/env.ts';
import { recordEvidence } from '../../lib/evidence.ts';
import { Logger } from '../../lib/log.ts';
import { Budget } from '../../lib/budget.ts';
import { resolveNetwork, type Network } from '../../lib/network.ts';
import { altanaFromEnv, type AltanaSpend } from '../../integrations/altana/session.ts';
import { agentVaultFromEnv, type AgentVault } from '../../integrations/agentvault/client.ts';
import { peopleFinderFromEnv } from '../people_finder/finder.ts';
import type { Contact, PeopleFinder } from '../people_finder/vendor.ts';
import { draftFor, pendingDrafts, type Draft } from '../messenger/draft.ts';
import { scoreCandidate, scoreCompany, type Candidate, type ScoredCompany } from '../enrichment/score.ts';
import { inferenceRoute } from '../../integrations/buy/client.ts';

export interface RunCohortOptions {
  /** The ICP description, as the client paid for it. */
  icp: string;
  limit: number;
  /** Explicit candidates; otherwise loaded from COHORT_CANDIDATES_FILE. */
  candidates?: Candidate[];
  /** Roles the people finder should look for. */
  roles?: string[];
  /** Buy inference over x402 for candidates that pass the rubric. */
  useInference?: boolean;
}

export interface CohortReport {
  cohortId: string;
  icp: string;
  createdAt: string;
  session: ReturnType<AltanaSpend['status']>;
  scored: ScoredCompany[];
  qualified: ScoredCompany[];
  contacts: Contact[];
  drafts: Draft[];
  /** Paid calls the crew made for this cohort, with their receipts. */
  purchases: Array<{ what: string; amountUsd: number; txHash?: string; url?: string }>;
  /** What is left of the client's commission after this cohort. */
  budgetRemainingUsd: number;
  /** The Agent Vault session that unlocked the data (label + non-secret handle). */
  vaultSession?: { label: string; handle: string };
  /** The crew's ERC-8004 identities on disk, if registration has run. */
  agents: Array<{ role: string; agentId: string; txHash: string; registeredAt: string }>;
}

const DEFAULT_ROLES = ['Head of Customer Support', 'VP Operations', 'Head of Collections', 'COO'];

export function loadCandidates(file?: string): Candidate[] {
  const path = resolve(process.cwd(), file ?? optional('COHORT_CANDIDATES_FILE') ?? 'data/candidates.json');
  if (!existsSync(path)) {
    throw new ConfigError(
      `no candidate list at ${path}. Add one (the operator's neobank/card-processor list) or pass candidates explicitly.`,
    );
  }
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Candidate[] | { candidates: Candidate[] };
  return Array.isArray(parsed) ? parsed : parsed.candidates;
}

export class Manager {
  private readonly log = new Logger('manager');
  private readonly net: Network;

  constructor(
    private readonly session: AltanaSpend,
    private readonly vault: AgentVault,
    private readonly budget: Budget,
    net: Network = resolveNetwork(),
    /** An explicit finder, for tests. Production resolves one from the environment. */
    private readonly peopleOverride?: PeopleFinder,
  ) {
    this.net = net;
  }

  /** Stages 2-6 of the run. Returns everything the crew produced. */
  async runCohort(options: RunCohortOptions): Promise<CohortReport> {
    const cohortId = `cohort_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${Date.now().toString(36)}`;
    this.log.info('cohort start', {
      cohortId,
      icp: options.icp,
      limit: options.limit,
      wallet: this.session.address,
      mode: this.session.mode,
    });

    const candidates = (options.candidates ?? loadCandidates()).slice(0, options.limit);
    if (candidates.length === 0) throw new ConfigError('no candidates to score');

    const purchases: CohortReport['purchases'] = [];

    // Stage 3: Enrichment scores each candidate against the ICP rubric. A passing
    // candidate buys a model's read over x402, paid from the session. Inference is
    // on by default whenever a paid route is configured; the deterministic score is
    // still the only gate, so a failed paid call never changes the verdict.
    const scored: ScoredCompany[] = [];
    const useInference = options.useInference ?? Boolean(inferenceRoute());
    if (options.useInference && !inferenceRoute()) {
      this.log.warn('inference requested but no BUY_INFERENCE_ROUTE or X402_INFERENCE_ENDPOINT is set');
    }
    for (const candidate of candidates) {
      let result: ScoredCompany;
      try {
        result = await scoreCandidate(candidate, { useInference, session: this.session });
      } catch (err) {
        this.log.warn('paid inference failed; the deterministic score stands', {
          domain: candidate.domain,
          error: (err as Error).message,
        });
        result = scoreCompany(candidate);
      }
      scored.push(result);
      if (result.inference) {
        const amountUsd = this.inferenceAmount();
        if (result.inference.txHash || amountUsd > 0) {
          this.budget.check(amountUsd, `x402 inference for ${result.domain}`);
          this.budget.commit(amountUsd, `x402 inference for ${result.domain}`, result.inference.txHash);
          purchases.push({
            what: `x402 inference — ${result.domain}`,
            amountUsd,
            ...(result.inference.txHash ? { txHash: result.inference.txHash } : {}),
            ...(optional('X402_INFERENCE_ENDPOINT') ? { url: optional('X402_INFERENCE_ENDPOINT') } : {}),
          });
        }
        if (result.inference.txHash) {
          recordEvidence({
            claim: `x402 paid inference for ${result.domain}`,
            kind: 'x402-payment',
            txHash: result.inference.txHash,
            note: `paid from ${this.session.mode} wallet ${this.session.address} on Celo ${this.net.name}`,
          });
        }
      }
    }
    const qualified = scored.filter((s) => s.pass).sort((a, b) => b.fitScore - a.fitScore);
    this.log.info('scoring done', { scored: scored.length, qualified: qualified.length });

    // Stage 4: the crew signs in to the data vendor's real website through Agent
    // Vault — a regular website with a sign-in form, not an API host (the Agent
    // Vault track requires acting on a regular website, and that website is the one
    // submitted). It fills mock tokens; the vault substitutes the real email,
    // password and TOTP inside its own browser, so the crew holds none of them. The
    // login returns a non-secret session handle, and the crew refuses to buy data
    // without it, so a run with no vault session reaches no data.
    let vaultSession: { label: string; handle: string } | undefined;
    let openSession: Awaited<ReturnType<AgentVault['vaultedLogin']>> | undefined;
    if (qualified.length > 0) {
      const siteUrl = optional('DATA_VENDOR_SITE_URL') ?? 'https://contactout.com';
      openSession = await this.vault.vaultedLogin({
        siteUrl,
        loginId: optional('DATA_VENDOR_LOGIN_ID') ?? 'data-vendor',
      });
      vaultSession = { label: openSession.label, handle: openSession.handle };
      const host = new URL(siteUrl).host;
      recordEvidence({
        claim: `Agent Vault vaulted login on ${host}`,
        kind: 'agentvault-login',
        url: openSession.url(),
        note: `signed in to the regular website ${siteUrl}; login "${openSession.label}" — credentials substituted inside the vault; session ${openSession.handle} unlocks the paid data calls`,
      });
      this.log.info('vaulted login complete', { site: host, label: openSession.label, session: openSession.handle });
    }

    // Stage 5: buy person-level contact data from Buy's real x402 routes. The crew
    // holds no funds, card or key, so it cannot settle these 402s without the Agent
    // Vault agent wallet: no vault, no payment, no data. The search finds the people
    // at the company; the enrich adds the work email. Each step holds a second vendor
    // route (used only on a miss), and every purchase is budget-checked and recorded.
    const finder =
      this.peopleOverride ??
      peopleFinderFromEnv(this.vault, {
        ...(vaultSession ? { sessionHandle: vaultSession.handle } : {}),
        onPurchase: (purchase) => {
          const amountUsd = Number(purchase.amountUsd ?? 0);
          if (amountUsd > 0) {
            this.budget.check(amountUsd, purchase.what);
            this.budget.commit(amountUsd, purchase.what, purchase.txHash);
          }
          if (purchase.fallback) {
            this.log.warn('fallback vendor route used', {
              phase: purchase.phase,
              vendor: purchase.vendor,
              url: purchase.url,
            });
          }
          purchases.push(purchase);
          recordEvidence({
            claim: purchase.what,
            kind: purchase.txHash ? 'agentvault-checkout' : 'note',
            ...(purchase.txHash ? { txHash: purchase.txHash } : {}),
            url: purchase.url,
            note: purchase.txHash
              ? `${purchase.phase} via ${purchase.vendor}${purchase.fallback ? ' (fallback)' : ''}; paid from the Agent Vault agent wallet (the crew holds no card, key or password)`
              : `offline rehearsal: the mock vault sent no payment (${purchase.phase} via ${purchase.vendor}${purchase.fallback ? ', fallback' : ''})`,
          });
        },
      });

    const contacts: Contact[] = [];
    const roles = options.roles ?? DEFAULT_ROLES;
    for (const company of qualified) {
      contacts.push(...(await finder.findPeople(company.domain, roles, company.name)));
    }
    // The browser stays open exactly as long as the data call needs it, then stops.
    await openSession?.close();

    // Stage 6: messenger drafts into the review queue only.
    const drafts: Draft[] = [];
    for (const contact of contacts) {
      const company = qualified.find((c) => c.domain === contact.domain);
      if (!company) continue;
      drafts.push(draftFor(contact, company));
    }
    this.log.info('drafts queued for review', { drafts: drafts.length });

    const report: CohortReport = {
      cohortId,
      icp: options.icp,
      createdAt: new Date().toISOString(),
      session: this.session.status(),
      scored,
      qualified,
      contacts,
      drafts,
      purchases,
      budgetRemainingUsd: this.budget.remainingUsd,
      ...(vaultSession ? { vaultSession } : {}),
      agents: this.agentIdentities(),
    };
    this.persist(report);
    recordEvidence({
      claim: `cohort ${cohortId} delivered`,
      kind: 'note',
      note: `${qualified.length} qualified, ${drafts.length} drafts pending review`,
    });
    return report;
  }

  /** The price of one inference purchase, as the operator configured it. */
  private inferenceAmount(): number {
    const raw = optional('X402_MAX_AMOUNT_PER_PAYMENT') ?? '0.5';
    const value = Number(raw);
    return Number.isFinite(value) ? value : 0;
  }

  /** The crew's ERC-8004 identities on disk (`.state/agents.json`), for the report. */
  private agentIdentities(): CohortReport['agents'] {
    const path = resolve(process.cwd(), '.state/agents.json');
    if (!existsSync(path)) return [];
    try {
      const reg = JSON.parse(readFileSync(path, 'utf8')) as {
        agents?: Record<string, { agentId: string; txHash: string; registeredAt: string }>;
      };
      return Object.entries(reg.agents ?? {}).map(([role, a]) => ({
        role,
        agentId: a.agentId,
        txHash: a.txHash,
        registeredAt: a.registeredAt,
      }));
    } catch {
      return [];
    }
  }

  private persist(report: CohortReport): void {
    const dir = resolve(process.cwd(), '.state/cohorts');
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, `${report.cohortId}.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  /** Mark a draft approved. A human sends it; the Manager does not. */
  approveDraft(draftId: string, file?: string): Draft {
    return this.setDraftStatus(draftId, 'approved', file);
  }

  rejectDraft(draftId: string, file?: string): Draft {
    return this.setDraftStatus(draftId, 'rejected', file);
  }

  private setDraftStatus(draftId: string, status: 'approved' | 'rejected', file?: string): Draft {
    const path = resolve(process.cwd(), file ?? process.env.REVIEW_QUEUE_FILE ?? '.state/review_queue.jsonl');
    if (!existsSync(path)) throw new ConfigError(`no review queue at ${path}`);
    const rows = readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Draft);
    const target = rows.find((d) => d.draftId === draftId);
    if (!target) throw new ConfigError(`no draft ${draftId} in the review queue`);
    target.status = status as Draft['status'];
    writeFileSync(path, `${rows.map((d) => JSON.stringify(d)).join('\n')}\n`, 'utf8');
    this.log.info('draft status set', { draftId, status });
    return target;
  }
}

/**
 * Build the Manager from the environment. Uses the live session when one is granted.
 *
 * `budgetFile` scopes the client commission. A paid server job passes its own
 * file so one client's spend can never eat the next client's commission; the
 * scripts keep the shared `.state/budget.json`.
 */
export async function managerFromEnv(options: { budgetFile?: string } = {}): Promise<Manager> {
  const net = resolveNetwork();
  const session = await altanaFromEnv(net);
  // The client's commission mirrors the session's on-chain cap: the local budget
  // guard can never exceed it, so the two rails draw on one client budget. (The
  // chain enforces the cap only on Altana-signed transactions; for the vault's
  // off-chain data call this clamp is a local mirror, not on-chain enforcement.)
  const cap = Math.min(number('COHORT_BUDGET_USD', 25), session.status().remainingUsd);
  return new Manager(session, agentVaultFromEnv(), new Budget(cap, options.budgetFile), net);
}

export { pendingDrafts };
