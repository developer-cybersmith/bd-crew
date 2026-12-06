/**
 * Pure-logic tests: the ICP rubric, the budget guard, the session policy, and
 * the attribution suffix. No network, no secrets.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreCompany, WEIGHTS, PASS_THRESHOLD } from '../src/agents/enrichment/score.ts';
import { Budget } from '../src/lib/budget.ts';
import { PolicyError } from '../src/lib/errors.ts';
import { toBaseUnits, NETWORKS, TOKENS, resolveToken } from '../src/lib/network.ts';
import { LocalSession } from '../src/integrations/altana/session.ts';
import { guard, extractPriceUsd } from '../src/integrations/x402/buyer.ts';
import { MockAgentVault } from '../src/integrations/agentvault/client.ts';
import { composeDraft } from '../src/agents/messenger/draft.ts';
import { privateKeyToAccount } from 'viem/accounts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('weights sum to 100', () => {
  assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
});

test('a full-signal company scores 100 and passes', () => {
  const scored = scoreCompany({
    domain: 'solid.example',
    signals: {
      digitalFirstCard: true,
      highSupportCallVolume: true,
      hiringSupportOrCollections: true,
      fundingStage: 'growth',
    },
  });
  assert.equal(scored.fitScore, 100);
  assert.equal(scored.band, 'strong');
  assert.equal(scored.pass, true);
});

test('a weak company scores below the gate', () => {
  const scored = scoreCompany({
    domain: 'legacy.example',
    signals: {
      digitalFirstCard: false,
      highSupportCallVolume: false,
      hiringSupportOrCollections: false,
      fundingStage: 'public',
    },
  });
  assert.ok(scored.fitScore < PASS_THRESHOLD);
  assert.equal(scored.pass, false);
  assert.equal(scored.band, 'weak');
});

test('toBaseUnits respects token decimals', () => {
  const usdc = resolveToken('USDC', NETWORKS.mainnet);
  assert.equal(toBaseUnits('0.01', usdc), '10000');
  assert.equal(toBaseUnits('10', usdc), '10000000');
  assert.equal(toBaseUnits('0', usdc), '0');
  assert.equal(TOKENS.mainnet.USDC?.decimals, 6);
});

test('budget refuses and then allows a spend', () => {
  const dir = mkdtempSync(join(tmpdir(), 'budget-'));
  const budget = new Budget(10, join(dir, 'b.json'));
  assert.throws(() => budget.commit(11, 'too much'), PolicyError);
  budget.commit(4, 'first');
  assert.equal(budget.remainingUsd, 6);
  budget.commit(6, 'second');
  assert.equal(budget.remainingUsd, 0);
  assert.throws(() => budget.commit(0.01, 'over'), PolicyError);
});

test('session policy enforces allowlist, cap and expiry', () => {
  const account = privateKeyToAccount(`0x${'11'.repeat(32)}` as `0x${string}`);
  const usdc = TOKENS.mainnet.USDC!;
  const session = new LocalSession(
    {
      token: usdc,
      spendCapUsd: 5,
      allowlist: [usdc.address],
      expiresAt: new Date(Date.now() + 3600_000),
    },
    account,
  );
  assert.doesNotThrow(() => session.check(usdc.address, 5));
  assert.throws(() => session.check(usdc.address, 6), PolicyError);
  assert.throws(() => session.check('0x000000000000000000000000000000000000dEaD', 1), PolicyError);
  assert.equal(session.remainingUsd, 5);
  assert.equal(session.status().allowlist.includes(usdc.address), true);
});

test('an expired session refuses everything', () => {
  const account = privateKeyToAccount(`0x${'22'.repeat(32)}` as `0x${string}`);
  const usdc = TOKENS.mainnet.USDC!;
  const session = new LocalSession(
    { token: usdc, spendCapUsd: 5, allowlist: [usdc.address], expiresAt: new Date(Date.now() - 1000) },
    account,
  );
  assert.throws(() => session.check(usdc.address, 1), PolicyError);
  assert.equal(session.status().expired, true);
  assert.equal(session.mode, 'local');
});

test('the x402 buyer refuses a price above the per-payment cap', () => {
  assert.doesNotThrow(() => guard(0.25, '0.5'));
  assert.throws(() => guard(0.75, '0.5'), PolicyError);
});

test('the 402 challenge price is read in dollars', () => {
  const payload = { accepts: [{ maxAmountRequired: '250000', asset: '0xcebA9300f2b948710d2653dD7B07f33A8B32118C' }] };
  assert.equal(extractPriceUsd(payload), 0.25);
  assert.equal(extractPriceUsd({}), undefined);
});

test('two contacts at one company get distinct draft ids', () => {
  const company = scoreCompany({
    domain: 'chime.example',
    signals: { digitalFirstCard: true, highSupportCallVolume: true, hiringSupportOrCollections: true, fundingStage: 'growth' },
  });
  const a = composeDraft({ name: 'Ada One', title: 'Head of Support', company: 'chime.example', domain: 'chime.example' }, company);
  const b = composeDraft({ name: 'Ada Two', title: 'VP Ops', company: 'chime.example', domain: 'chime.example' }, company);
  assert.notEqual(a.draftId, b.draftId);
  assert.match(a.draftId, /^draft_[0-9a-f]{16}$/);
});

test('the offline Agent Vault driver performs no browser action and no payment', async () => {
  const vault = new MockAgentVault();
  assert.equal(await vault.agentWallet(), 'av_wallet_mock');
  const logins = await vault.listLogins();
  assert.equal(logins[0]?.label, 'proxycurl');

  const session = await vault.vaultedLogin({ siteUrl: 'https://nubela.co/proxycurl/dashboard', loginId: 'proxycurl' });
  assert.equal(session.label, 'proxycurl');
  assert.equal((await session.observe()).mock, true);
  await session.close();

  const receipt = await vault.pay({ url: 'https://gateway.usebuy.ai/v1/example', maxAmountUsd: '0.05' });
  assert.equal(receipt.outcome, 'paid');
  assert.equal(receipt.txHash, undefined);
});
