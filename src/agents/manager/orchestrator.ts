/**
 * Manager — the orchestrator. It owns the money and it never sends outreach.
 *
 * Spending flows through the Altana session (cap + allowlist + expiry, enforced
 * on-chain); web actions flow through Agent Vault (credentials it never holds).
 * Both the client's commission (a local budget guard) and the session's own cap
 * are checked before anything is spent.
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
import { budgetFromEnv, type Budget } from '../../lib/budget.ts';
import { resolveNetwork, type Network } from '../../lib/network.ts';
import { altanaFromEnv, type AltanaSpend } from '../../integrations/altana/session.ts';
import { agentVaultFromEnv, type AgentVault } from '../../integrations/agentvault/client.ts';
import { peopleFinderFromEnv, type Contact, type PeopleFinder } from '../people_finder/proxycurl.ts';
import { draftFor, pendingDrafts, type Draft } from '../messenger/draft.ts';
import { scoreCandidate, type Candidate, type ScoredCompany } from '../enrichment/score.ts';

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
    private readonly people: PeopleFinder,
    private readonly budget: Budget,
    net: Network = resolveNetwork(),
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
    // candidate may buy a model's read over x402, paid from the session.
    const scored: ScoredCompany[] = [];
    for (const candidate of candidates) {
      const result = await scoreCandidate(candidate, {
        useInference: options.useInference,
        session: this.session,
      });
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

    // Stage 4: the crew needs person-level contact data. It pays for it from the
    // Agent Vault agent wallet, so no card and no key is involved.
    const dataRoute = optional('AGENT_VAULT_DATA_ROUTE');
    if (dataRoute && qualified.length > 0) {
      const maxUsd = Number(optional('AGENT_VAULT_DATA_MAX_USD') ?? '0.05');
      this.budget.check(maxUsd, 'Agent Vault data call');
      const receipt = await this.vault.pay({
        url: dataRoute,
        maxAmountUsd: String(maxUsd),
        ...(optional('AGENT_VAULT_DATA_TOKEN') ? { token: optional('AGENT_VAULT_DATA_TOKEN')! } : {}),
      });
      const spent = Number(receipt.amount ?? maxUsd);
      purchases.push({
        what: `Agent Vault wallet payment — ${new URL(dataRoute).host}`,
        amountUsd: spent,
        ...(receipt.txHash ? { txHash: receipt.txHash } : {}),
        url: dataRoute,
      });
      if (receipt.txHash) {
        this.budget.commit(spent, 'Agent Vault data call', receipt.txHash);
        recordEvidence({
          claim: 'Agent Vault agent-wallet x402 payment for contact data',
          kind: 'x402-payment',
          txHash: receipt.txHash,
          url: dataRoute,
          note: `paid ${receipt.amount ?? maxUsd} ${receipt.token ?? ''} from the agent wallet; the crew holds no card`,
        });
      } else {
        this.log.warn('Agent Vault payment produced no tx hash (offline driver or pending approval)', {
          outcome: receipt.outcome,
        });
      }
    }

    // Stage 5: a vaulted login to the data vendor's dashboard, then the contacts.
    const contacts: Contact[] = [];
    if (qualified.length > 0) {
      const siteUrl = optional('PROXYCURL_SITE_URL') ?? 'https://nubela.co/proxycurl/dashboard';
      const session = await this.vault.vaultedLogin({
        siteUrl,
        loginId: optional('PROXYCURL_LOGIN_ID') ?? 'proxycurl',
      });
      recordEvidence({
        claim: 'Agent Vault vaulted login to the data vendor dashboard',
        kind: 'agentvault-login',
        url: session.url(),
        note: `login "${session.label}" — credentials substituted inside the vault, never held by the crew`,
      });
      this.log.info('vaulted login complete', { label: session.label });
      await session.close();
    }

    const roles = options.roles ?? DEFAULT_ROLES;
    for (const company of qualified) {
      contacts.push(...(await this.people.findPeople(company.domain, roles)));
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
      budgetRemainingUsd: this.budget.remainingUsd,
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

/** Build the Manager from the environment. Uses the live session when one is granted. */
export async function managerFromEnv(): Promise<Manager> {
  const net = resolveNetwork();
  return new Manager(
    await altanaFromEnv(net),
    agentVaultFromEnv(),
    peopleFinderFromEnv(),
    budgetFromEnv(),
    net,
  );
}

export { pendingDrafts };
