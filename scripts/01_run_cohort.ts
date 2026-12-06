#!/usr/bin/env tsx
/**
 * 01 — run one prospecting cohort end to end.
 *
 *   npm run cohort
 *   npm run cohort -- --icp "..." --limit 8 --inference
 *
 * Stages: load ICP + candidates -> enrichment scores (may buy inference over x402
 * from the Altana session) -> vaulted login to the data vendor -> buy contact data
 * per domain with the Agent Vault agent wallet -> messenger drafts into the review
 * queue. Nothing is sent: drafts wait for a human.
 *
 * With `ALTANA_SESSION_KEY` set and a granted session on disk, every spend runs
 * under the on-chain session key. Without it, the run uses the offline mirror.
 */
import { loadEnv, number, optional } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { managerFromEnv, type RunCohortOptions } from '../src/agents/manager/orchestrator.ts';

const log = new Logger('cohort');

function flagValue(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  loadEnv();

  // Offline rehearsal: point the crew at a Buy data route so the vault-paid data
  // path runs with the mock vault. Live (an Agent Vault key is set) this is left
  // to the operator: a real run uses the configured route or the plain finder.
  if (
    !process.env.SELF_AGENT_PAY_API_KEY &&
    !process.env.AGENT_VAULT_DATA_ROUTE &&
    !process.env.BUY_DATA_ROUTE &&
    !process.argv.includes('--no-vault-data')
  ) {
    process.env.AGENT_VAULT_DATA_ROUTE = 'https://gateway.usebuy.ai/v1/people/find';
  }

  const options: RunCohortOptions = {
    icp: flagValue('icp') ?? optional('COHORT_ICP') ?? 'voice-AI customer automation -> US neobanks & card processors',
    limit: Number(flagValue('limit') ?? number('COHORT_LIMIT', 8)),
    ...(process.argv.includes('--inference') ? { useInference: true } : {}),
  };

  const manager = await managerFromEnv();
  const report = await manager.runCohort(options);

  process.stdout.write(
    `${JSON.stringify(
      {
        cohortId: report.cohortId,
        icp: report.icp,
        session: report.session,
        qualified: report.qualified.map((c) => ({ domain: c.domain, fitScore: c.fitScore, band: c.band })),
        contacts: report.contacts.length,
        drafts: report.drafts.length,
        purchases: report.purchases,
        budgetRemainingUsd: report.budgetRemainingUsd,
      },
      null,
      2,
    )}\n`,
  );
  log.info('cohort delivered', { cohortId: report.cohortId, drafts: report.drafts.length });
}

// `loadCandidates` is exported for callers that want the seed list without a run.
main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
