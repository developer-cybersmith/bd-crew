#!/usr/bin/env tsx
/**
 * 00 — register the crew's four agents on ERC-8004, tagged.
 *
 * GOLDEN RULE: run this BEFORE any transaction meant to count. This script is
 * the FIRST thing that goes on-chain, and it refuses to run without an
 * ERC-8021 tag — because a tag cannot be added retroactively.
 *
 *   npm run register              # register any agent not yet registered
 *   npm run register -- --dry-run # print the plan, send nothing
 *   npm run register -- --only manager --force
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, optional } from '../src/lib/env.ts';
import { attributionCode, agentAddress, verifyTag } from '../src/lib/wallet.ts';
import { resolveNetwork, scan8004, type Network } from '../src/lib/network.ts';
import { recordEvidence } from '../src/lib/evidence.ts';
import { registerAgent, type RegistrationFile } from '../src/integrations/erc8004.ts';
import { Logger } from '../src/lib/log.ts';

const log = new Logger('register');

type Role = 'manager' | 'enrichment' | 'people_finder' | 'messenger';
const ROLES: Role[] = ['manager', 'enrichment', 'people_finder', 'messenger'];

const DESCRIPTION: Record<Role, string> = {
  manager: 'Orchestrator of the BD Crew prospecting engine; holds the Altana session key and pays for the job.',
  enrichment: 'Scores candidate companies against the ICP and buys inference per request over x402.',
  people_finder: 'Finds the right contacts via paid, vaulted contact data.',
  messenger: 'Drafts personalized first touches into a human review queue. Never sends.',
};

interface Registry {
  agents: Partial<Record<Role, { agentId: string; txHash: string; registeredAt: string }>>;
}

/**
 * One registry file per network. A shared file would let a mainnet run silently
 * reuse the testnet agent IDs — a false "registered" claim on the judged chain.
 */
function registryPath(net: Network): string {
  return resolve(process.cwd(), `.state/agents.${net.name}.json`);
}

function readRegistry(net: Network): Registry {
  const path = registryPath(net);
  if (!existsSync(path)) return { agents: {} };
  return JSON.parse(readFileSync(path, 'utf8')) as Registry;
}

function writeRegistry(net: Network, reg: Registry): void {
  const path = registryPath(net);
  mkdirSync(resolve(process.cwd(), '.state'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(reg, null, 2)}\n`, 'utf8');
}

function registrationFile(role: Role, wallet: `0x${string}`, net: Network): RegistrationFile {
  const endpoint = optional('SELLER_PUBLIC_URL');
  return {
    name: `BD Crew — ${role}`,
    description: DESCRIPTION[role],
    version: '0.1.0',
    type: 'prospecting-agent',
    wallet,
    services:
      role === 'manager'
        ? [
            {
              name: 'x402-cohort',
              endpoint: endpoint ?? `http://localhost:${optional('SELLER_PORT') ?? '8402'}/cohort`,
              description: 'Commission a prospecting cohort build; paid over x402.',
            },
          ]
        : [],
  } satisfies RegistrationFile;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function flagValue(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  loadEnv();
  const net = resolveNetwork();
  const dryRun = hasFlag('dry-run');
  const force = hasFlag('force');
  const only = flagValue('only') as Role | undefined;

  const tag = attributionCode();
  if (!tag) {
    log.error('CELO_ATTRIBUTION_TAG is not set — refusing to register (the tag cannot be added later)');
    log.error('get the tag from the Loops entry, set it in .env, then run this again');
    process.exitCode = 2;
    return;
  }

  const roles = only ? [only] : ROLES;
  const registry = readRegistry(net);
  const payTo = optional('SELLER_PAY_TO');

  if (dryRun) {
    const plan = {
      network: net.name,
      chainId: net.chainId,
      attributionTag: tag,
      agentWallet: agentAddress(),
      payTo: payTo ?? null,
      wouldRegister: roles.filter((r) => force || !registry.agents[r]),
    };
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return;
  }

  for (const role of roles) {
    if (registry.agents[role] && !force) {
      log.info('already registered, skipping', { role, agentId: registry.agents[role]!.agentId });
      continue;
    }
    const result = await registerAgent(net, registrationFile(role, agentAddress(), net));
    const agentId = result.agentId.toString();
    registry.agents[role] = { agentId, txHash: result.hash, registeredAt: new Date().toISOString() };
    writeRegistry(net, registry);

    const codes = await verifyTag(net, result.hash);
    recordEvidence({
      claim: `ERC-8004 registration of the ${role} agent`,
      kind: 'erc8004-registration',
      txHash: result.hash,
      url: scan8004(agentId),
      note: `agentId ${agentId}; attribution ${codes.length ? codes.join(',') : 'MISSING'}`,
    });
    log.info('registered', { role, agentId, txHash: result.hash, tagged: codes.length > 0, scan: scan8004(agentId) });
    if (codes.length === 0) {
      log.error('no attribution tag found on the registration tx — stop and fix the wiring', { role });
      process.exitCode = 1;
      return;
    }
  }

  process.stdout.write(`registration complete — ids in .state/agents.${net.name}.json\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
