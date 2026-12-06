/**
 * Manager — the orchestrator.
 *
 * It owns the money. Spending flows through the Altana session-key wallet
 * (cap + allowlist + expiry). It never holds the card or the merchant password:
 * a purchase goes through Agent Vault.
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
import { optional } from '../../lib/env.ts';
import { recordEvidence } from '../../lib/evidence.ts';
import { Logger } from '../../lib/log.ts';
import { resolveNetwork, type Network } from '../../lib/network.ts';
import { altanaFromEnv, type AltanaSession } from '../../integrations/altana/session.ts';
import { agentVaultFromEnv, type AgentVault } from '../../integrations/agentvault/client.ts';
import { peopleFinderFromEnv, type Contact, type PeopleFinder } from '../people_finder/proxycurl.ts';
import { draftFor, pendingDrafts, type Draft } from '../messenger/draft.ts';
import {
  scoreCandidate,
  type Candidate,
  type ScoredCompany,
} from '../enrichment/score.ts';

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
  session: ReturnType<AltanaSession['status']>;
  scored: ScoredCompany[];
  qualified: ScoredCompany[];
  contacts: Contact[];
  drafts: Draft[];
  purchases: Array<{ merchant: string; orderId: string; amountUsd: number; receiptUrl?: string }>;
}

const DEFAULT_ROLES = ['Head of Customer Support', 'VP Operations', 'Head of Collections', 'COO'];

export function loadCandidates(file?: string): Candidate[] {
  const path = resolve(process.cwd(), file ?? optional('COHORT_CANDIDATES_FILE') ?? 'data/candidates.json');
  if (!existsSync(path)) {
    throw new ConfigError(
      `no candidate list at ${path}. Add one (Ravi's neobank/card-processor list) or pass candidates explicitly.`,
    );
  }
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Candidate[] | { candidates: Candidate[] };
  return Array.isArray(parsed) ? parsed : parsed.candidates;
}

export class Manager {
  private readonly log = new Logger('manager');
  private readonly net: Network;

  constructor(
    private readonly session: AltanaSession,
    private readonly vault: AgentVault,
    private readonly people: PeopleFinder,
    net: Network = resolveNetwork(),
  ) {
    this.net = net;
  }

  /** Stage 1-5 of the run. Returns everything the crew produced. */
  async runCohort(options: RunCohortOptions): Promise<CohortReport> {
    const cohortId = `cohort_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${Date.now().toString(36)}`;
    this.log.info('cohort start', { cohortId, icp: options.icp, limit: options.limit, session: this.session.address });

    const candidates = (options.candidates ?? loadCandidates()).slice(0, options.limit);
    if (candidates.length === 0) throw new ConfigError('no candidates to score');

    // Stage 2: Enrichment scores each candidate; a passing one may buy inference.
    const scored: ScoredCompany[] = [];
    for (const candidate of candidates) {
      const result = await scoreCandidate(candidate, { useInference: options.useInference });
      scored.push(result);
      if (result.inference?.txHash) {
        recordEvidence({
          claim: `x402 paid inference for ${result.domain}`,
          kind: 'x402-payment',
          txHash: result.inference.txHash,
          note: `payer ${this.session.address} on Celo ${this.net.name}`,
        });
      }
    }
    const qualified = scored.filter((s) => s.pass).sort((a, b) => b.fitScore - a.fitScore);
    this.log.info('scoring done', { scored: scored.length, qualified: qualified.length });

    // Stage 4: buy the contact-data pack with the vaulted card.
    const purchases: CohortReport['purchases'] = [];
    if (qualified.length > 0) {
      const receipt = await this.vault.checkout({
        merchantUrl: optional('PROXYCURL_PRICING_URL') ?? 'https://nubela.co/proxycurl/pricing',
        planId: optional('PROXYCURL_PLAN_ID') ?? 'credit-pack',
        amountUsd: Number(optional('PROXYCURL_PACK_USD') ?? 10),
      });
      purchases.push(receipt);
      recordEvidence({
        claim: 'Agent Vault vaulted-card purchase of the Proxycurl credit pack',
        kind: 'agentvault-checkout',
        url: receipt.receiptUrl,
        note: `order ${receipt.orderId} — $${receipt.amountUsd} at ${receipt.merchant} (card never seen by the agent)`,
      });
    }

    // Stage 5: people finder pulls contacts via the vaulted login.
    const roles = options.roles ?? DEFAULT_ROLES;
    const contacts: Contact[] = [];
    if (qualified.length > 0) {
      const browser = await this.vault.vaultedLogin({
        siteUrl: optional('PROXYCURL_SITE_URL') ?? 'https://nubela.co/proxycurl/dashboard',
        loginId: optional('PROXYCURL_LOGIN_ID') ?? 'proxycurl',
      });
      recordEvidence({
        claim: 'Agent Vault vaulted login to the Proxycurl dashboard',
        kind: 'agentvault-login',
        note: `session ${browser.sessionId} — password swapped inside the enclave, never in this repo`,
      });
      for (const company of qualified) {
        const found = await this.people.findPeople(company.domain, roles);
        contacts.push(...found);
      }
      await browser.close();
    }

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
    };
    this.persist(report);
    recordEvidence({ claim: `cohort ${cohortId} delivered`, kind: 'note', note: `${qualified.length} qualified, ${drafts.length} drafts pending review` });
    return report;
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

export function managerFromEnv(): Manager {
  return new Manager(altanaFromEnv(), agentVaultFromEnv(), peopleFinderFromEnv());
}

export { pendingDrafts };
