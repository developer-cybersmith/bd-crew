#!/usr/bin/env tsx
/**
 * 02 — the canonical end-to-end demo: one clean run of the whole product.
 *
 *   npm run demo                 # offline rehearsal (no secrets), narrated
 *   npm run demo -- --limit 4 --inference
 *
 * It does, in order, and prints each step with its evidence:
 *   1. a client commissioned a cohort (the ICP)
 *   2. Enrichment scores every candidate against the rubric (and may pay for
 *      inference over x402, from the Altana session)
 *   3. the crew signs in to the data vendor through Agent Vault (the vault
 *      substitutes the credentials; the crew holds none) and gets a session handle
 *   4. the crew buys employee data from Buy's real x402 routes with the Agent
 *      Vault agent wallet: a paid people search, then a paid enrich per person
 *      (the offline mock vault answers the same route shapes; `--no-vault-data`
 *      falls back to the plain finder)
 *   5. the Messenger drafts first touches into a human review queue
 *   6. a human approves one draft and rejects one — nothing is ever sent
 *   7. the run is written to .state/demo_transcript.md and the evidence ledger
 *
 * Live or offline is decided entirely by the environment (see .env.example):
 * with no secrets it uses the offline session + mock vault; with them, the same
 * flow spends on-chain under the Altana session key.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, number, optional } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { readEvidence } from '../src/lib/evidence.ts';
import { managerFromEnv, type CohortReport, type RunCohortOptions } from '../src/agents/manager/orchestrator.ts';

const log = new Logger('demo');
const QUEUE = '.state/demo_review_queue.jsonl';
const BUDGET = '.state/demo_budget.json';

function flagValue(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function line(label: string, value: string): string {
  return `- ${label}: ${value}`;
}

function transcript(report: CohortReport, approvedId: string | undefined, rejectedId: string | undefined): string {
  const parts: string[] = [];
  parts.push('# BD Crew — end-to-end run');
  parts.push('');
  // Never let a mock run look live. Say which one this is, at the top.
  const live = Boolean(process.env.SELF_AGENT_PAY_API_KEY) && report.session.mode === 'onchain';
  parts.push(
    live
      ? '- **Run mode: LIVE** — real vault and on-chain session; every spend below is real.'
      : '- **Run mode: OFFLINE REHEARSAL (MOCK)** — mock vault and a derived session with no on-chain authority. No payment is sent; all hashes and data are stand-ins.',
  );
  parts.push('');
  parts.push(line('Cohort', report.cohortId));
  parts.push(line('ICP', report.icp));
  parts.push(line('Created', report.createdAt));
  parts.push(line('Session wallet', `${report.session.address} (${report.session.mode})`));
  parts.push(line('Spend cap', `$${report.session.spendCapUsd} ${report.session.token}, remaining $${report.session.remainingUsd}`));
  parts.push(line('Expires', report.session.expiresAt));
  parts.push(line('Payer split', 'Agent Vault card rail pays for data; Altana wallet rail signs inference and transfers'));
  if (report.vaultSession) {
    parts.push(line('Agent Vault session', `${report.vaultSession.handle} (login "${report.vaultSession.label}")`));
  }
  parts.push('');
  parts.push('## Agent identities (ERC-8004)');
  if (report.agents.length === 0) {
    parts.push('- not registered yet — run `npm run register` (tagged) before any counted transaction');
  }
  for (const a of report.agents) {
    parts.push(`- ${a.role} — agentId ${a.agentId} (tx ${a.txHash})`);
  }
  parts.push('');
  parts.push('## Qualified companies');
  for (const c of report.qualified) {
    parts.push(`- ${c.domain} — fit ${c.fitScore} (${c.band})`);
  }
  parts.push('');
  parts.push('## Contacts found');
  parts.push(line('Count', String(report.contacts.length)));
  for (const c of report.contacts) {
    parts.push(`- ${c.name} — ${c.title} @ ${c.company} <${c.linkedinUrl ?? c.email ?? c.domain}>`);
  }
  parts.push('');
  parts.push('## Purchases this cohort');
  if (report.purchases.length === 0) parts.push('- none (offline rehearsal, or nothing was paid for)');
  for (const p of report.purchases) {
    parts.push(`- ${p.what} — $${p.amountUsd}${p.txHash ? ` (tx ${p.txHash})` : ''}`);
  }
  parts.push('');
  parts.push('## Drafts queued for review (nothing sent)');
  parts.push(line('Count', String(report.drafts.length)));
  for (const d of report.drafts) {
    const state = d.draftId === approvedId ? 'approved' : d.draftId === rejectedId ? 'rejected' : 'pending_review';
    parts.push(`- [${state}] ${d.subject}`);
  }
  parts.push('');
  parts.push('## Budget');
  parts.push(line('Commission remaining', `$${report.budgetRemainingUsd}`));
  return `${parts.join('\n')}\n`;
}

async function main(): Promise<void> {
  loadEnv();

  // A clean, self-contained review queue and budget ledger, so the transcript
  // stands alone and a rehearsal is repeatable (the budget guard would otherwise
  // carry this run's spends into the next one).
  const queuePath = resolve(process.cwd(), QUEUE);
  mkdirSync(resolve(process.cwd(), '.state'), { recursive: true });
  writeFileSync(queuePath, '', 'utf8');
  process.env.REVIEW_QUEUE_FILE = QUEUE;
  process.env.BUDGET_FILE = BUDGET;
  rmSync(resolve(process.cwd(), BUDGET), { force: true });

  // The employee-enrichment path runs on Buy's real x402 routes by default (the
  // offline mock vault answers the same shapes). `--no-vault-data` turns it off so
  // the run falls back to a direct vendor key or the plain mock finder.
  if (process.argv.includes('--no-vault-data')) {
    process.env.BUY_PEOPLE = 'off';
  }

  const options: RunCohortOptions = {
    icp: flagValue('icp') ?? optional('COHORT_ICP') ?? 'voice-AI customer automation -> US neobanks & card processors',
    limit: Number(flagValue('limit') ?? number('COHORT_LIMIT', 8)),
    ...(process.argv.includes('--inference') ? { useInference: true } : {}),
  };

  const manager = await managerFromEnv();
  const report = await manager.runCohort(options);

  // Stage 6, the review gate: approve one, reject one. A human sends; the crew cannot.
  const approved = report.drafts[0];
  const rejected = report.drafts.length > 1 ? report.drafts[report.drafts.length - 1] : undefined;
  if (approved) manager.approveDraft(approved.draftId, QUEUE);
  if (rejected && rejected.draftId !== approved?.draftId) manager.rejectDraft(rejected.draftId, QUEUE);

  const out = resolve(process.cwd(), '.state/demo_transcript.md');
  writeFileSync(out, transcript(report, approved?.draftId, rejected?.draftId), 'utf8');

  const summary = {
    cohortId: report.cohortId,
    mode: report.session.mode,
    wallet: report.session.address,
    scored: report.scored.length,
    qualified: report.qualified.length,
    contacts: report.contacts.length,
    drafts: report.drafts.length,
    purchases: report.purchases,
    evidenceRows: readEvidence().length,
    transcript: out,
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  log.info('demo complete', { cohortId: report.cohortId, transcript: out });
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
