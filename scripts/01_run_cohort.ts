#!/usr/bin/env tsx
/**
 * 01 — run one prospecting cohort end to end.
 *
 *   npm run cohort
 *   npm run cohort -- --icp "..." --limit 8 --inference
 *
 * Stages: load ICP + candidates -> enrichment scores (may pay over x402) ->
 * vaulted-card purchase -> contacts via vaulted login -> messenger drafts into
 * the review queue. Nothing is sent: drafts wait for a human.
 */
import { loadEnv, number, optional } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { loadCandidates, managerFromEnv, type RunCohortOptions } from '../src/agents/manager/orchestrator.ts';

const log = new Logger('cohort');

function flagValue(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  loadEnv();

  const options: RunCohortOptions = {
    icp: flagValue('icp') ?? optional('COHORT_ICP') ?? 'voice-AI customer automation -> US neobanks & card processors',
    limit: Number(flagValue('limit') ?? number('COHORT_LIMIT', 8)),
    useInference: process.argv.includes('--inference'),
  };

  const manager = managerFromEnv();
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
