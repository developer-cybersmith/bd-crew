#!/usr/bin/env tsx
/**
 * serve — run the x402 seller endpoint (the crew's paid cohort job).
 *
 *   npm run seller
 *
 * A client POSTs to /cohort with no payment and gets a 402 price; it signs a
 * stablecoin authorization, retries, and the facilitator settles. Only then does
 * the manager build the cohort. Needs X402_API_KEY (created by a human at
 * https://x402.celo.org) and SELLER_PAY_TO (the wallet that receives the money).
 */
import { serve } from '@hono/node-server';
import { loadEnv, optional } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { buildSellerApp, sellerConfigFromEnv } from '../src/integrations/x402/seller.ts';
import { managerFromEnv } from '../src/agents/manager/orchestrator.ts';

const log = new Logger('seller');

async function main(): Promise<void> {
  loadEnv();
  const config = sellerConfigFromEnv();

  const app = buildSellerApp(config, async (job) => {
    log.info('paid job accepted', { jobId: job.jobId, icp: job.icp });
    const manager = await managerFromEnv({ budgetFile: `.state/budgets/${job.jobId}.json` });
    const report = await manager.runCohort({ icp: job.icp, limit: job.limit ?? 8 });
    // The whole report goes back: the checkout page renders each registered
    // agent's work and the handoffs between them from these fields.
    return {
      cohortId: report.cohortId,
      qualified: report.qualified.length,
      contacts: report.contacts.length,
      drafts: report.drafts,
      purchases: report.purchases,
      scored: report.scored,
      qualifiedCompanies: report.qualified,
      contactList: report.contacts,
      vaultSession: report.vaultSession,
      agents: report.agents,
      budgetRemainingUsd: report.budgetRemainingUsd,
    };
  });

  const port = Number(optional('SELLER_PORT') ?? 8402);
  serve({ fetch: app.fetch, port }, (info) => {
    log.info('seller listening', { port: info.port, path: config.path, payTo: config.payTo, asset: config.asset });
  });
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
