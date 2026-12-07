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
import { VaultPaidPeopleFinder, parseContacts } from '../src/agents/people_finder/vault_data.ts';
import { mapHunterContacts } from '../src/agents/people_finder/vendor.ts';
import {
  apifyProfileEnricherBody,
  apifyProfileSearchBody,
  BUY_ROUTES,
  clayPersonBody,
  contactoutQuery,
  enrichBatchSize,
  linkedinSearchBody,
  parseEnrichedPeople,
  parseEnrichedPerson,
  parsePeopleSearch,
  routeVendor,
  searchTier,
} from '../src/integrations/buy/routes.ts';
import { settlementEntry } from '../src/integrations/x402/seller.ts';
import { inferenceRoute, dataRoute, isBuyRoute } from '../src/integrations/buy/client.ts';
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

test('a v2 challenge quoted in `amount` is read, not the asset address', () => {
  // x402 v2 puts base units in `amount`. Reading `asset` instead parses the
  // address as hex and yields a ~1e40 dollar price, which the cap then refuses.
  const v2 = { accepts: [{ amount: '250000', asset: '0x01C5C0122039549AD1493B8220cABEdD739BC44E' }] };
  assert.equal(extractPriceUsd(v2), 0.25);
  const unknownToken = { accepts: [{ amount: '1000000000000000000', asset: '0x000000000000000000000000000000000000dEaD' }] };
  assert.equal(extractPriceUsd(unknownToken), 1000000000000);
  assert.equal(extractPriceUsd({ accepts: [{ amount: 'n/a', asset: '0x01C5C0122039549AD1493B8220cABEdD739BC44E' }] }), undefined);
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

test('the offline Agent Vault driver answers Buy routes and sends no payment', async () => {
  const vault = new MockAgentVault();
  assert.equal(await vault.agentWallet(), 'av_wallet_mock');
  const logins = await vault.listLogins();
  assert.equal(logins[0]?.label, 'data-vendor');

  const session = await vault.vaultedLogin({ siteUrl: 'https://gateway.usebuy.ai', loginId: 'data-vendor' });
  assert.equal(session.label, 'data-vendor');
  assert.match(session.handle, /^av_session_/);
  assert.equal((await session.observe()).mock, true);
  await session.close();

  // A body that matches the real search route answers paid, in the route's shape.
  const paid = await vault.pay({
    url: BUY_ROUTES.linkedinSearch,
    method: 'POST',
    body: JSON.stringify(linkedinSearchBody('Chime', ['Head of Customer Support'], 1)),
    maxAmountUsd: '0.023',
  });
  assert.equal(paid.outcome, 'paid');
  assert.equal(paid.txHash, undefined);
  assert.equal(parsePeopleSearch(paid.body).length, 1);

  // A body that matches no route answers unpaid, and nothing is sent.
  const unmatched = await vault.pay({ url: 'https://gateway.usebuy.ai/v1/example', maxAmountUsd: '0.05' });
  assert.equal(unmatched.outcome, 'unpaid');
});

test('the vault-paid finder buys a search then an enrich over the real Buy routes', async () => {
  const vault = new MockAgentVault();
  const purchases: Array<{ what: string; amountUsd: number }> = [];
  const session = await vault.vaultedLogin({ siteUrl: 'https://gateway.usebuy.ai', loginId: 'data-vendor' });
  const finder = new VaultPaidPeopleFinder(vault, {
    search: {
      route: BUY_ROUTES.linkedinSearch,
      maxAmountUsd: '0.103',
      maxResults: 5,
      build: (company, roles) => linkedinSearchBody(company, roles, 5),
    },
    enrich: {
      route: BUY_ROUTES.contactoutWorkEmail,
      maxAmountUsd: '0.523',
      build: (profileUrl) => contactoutQuery(profileUrl),
    },
    sessionHandle: session.handle,
    onPurchase: (p) => purchases.push(p),
  });
  const contacts = await finder.findPeople('chime.com', ['Head of Customer Support'], 'Chime');
  // The search returns people; the enrich adds a work email to each.
  assert.equal(contacts.length, 5);
  assert.equal(contacts[0]?.domain, 'chime.com');
  assert.match(contacts[0]?.email ?? '', /@/);
  assert.match(contacts[0]?.linkedinUrl ?? '', /linkedin\.com/);
  // One paid search call, then one paid enrich call per person.
  assert.equal(purchases.length, 6);
  assert.equal(purchases[0]?.amountUsd, 0.103);
  assert.match(purchases[0]?.what ?? '', /people search at Chime/);
  assert.equal(purchases[1]?.amountUsd, 0.523);
});

test('the vault session gates the purchase: no session means no data', async () => {
  const vault = new MockAgentVault();
  const noSession = new VaultPaidPeopleFinder(vault, {
    search: {
      route: BUY_ROUTES.linkedinSearch,
      maxAmountUsd: '0.103',
      maxResults: 5,
      build: (company, roles) => linkedinSearchBody(company, roles, 5),
    },
    sessionHandle: '',
  });
  await assert.rejects(() => noSession.findPeople('chime.com', ['Head of Customer Support']), /vault session/);
});

test('the Buy search body and enrich bodies match each route schema', () => {
  assert.deepEqual(linkedinSearchBody('Chime', ['Head of Customer Support'], 3), {
    body: { filters: { currentCompany: ['Chime'], title: ['Head of Customer Support'] } },
    maxResults: 5,
  });
  assert.deepEqual(contactoutQuery('https://www.linkedin.com/in/jane-doe'), {
    queryParams: { profile: 'https://www.linkedin.com/in/jane-doe' },
  });
  assert.deepEqual(clayPersonBody('https://www.linkedin.com/in/jane-doe'), {
    body: { 'Professional Profile URL': 'https://www.linkedin.com/in/jane-doe' },
  });
  assert.deepEqual(clayPersonBody('jane@chime.com'), { body: { Email: 'jane@chime.com' } });
  assert.deepEqual(apifyProfileSearchBody('Head of Customer Support Chime', 3), {
    body: { search: 'Head of Customer Support Chime' },
    maxResults: 5,
  });
  assert.deepEqual(apifyProfileSearchBody('VP Operations Chime', 5, 'United States'), {
    body: { search: 'VP Operations Chime', locations: ['United States'] },
    maxResults: 5,
  });
  assert.deepEqual(apifyProfileEnricherBody(['https://www.linkedin.com/in/a', 'https://www.linkedin.com/in/b']), {
    body: { profileUrls: ['https://www.linkedin.com/in/a', 'https://www.linkedin.com/in/b'] },
    maxResults: 5,
  });
  assert.equal(enrichBatchSize(BUY_ROUTES.apifyProfileEnricher), 10);
  assert.equal(enrichBatchSize(BUY_ROUTES.contactoutWorkEmail), 1);
});

test('the search price tier covers the request', () => {
  assert.equal(searchTier(1).maxResults, 1);
  assert.equal(searchTier(1).usd, '0.023');
  assert.equal(searchTier(2).maxResults, 5);
  assert.equal(searchTier(5).usd, '0.103');
  assert.equal(searchTier(7).maxResults, 10);
  assert.equal(searchTier(7).usd, '0.203');
});

test('the Buy parsers read people from a search and an enrich response', () => {
  const search = parsePeopleSearch(
    JSON.stringify({
      data: {
        results: [
          { name: 'Dana Reed', headline: 'Head of Customer Support', url: 'https://www.linkedin.com/in/dana', company: 'Chime', location: 'United States' },
        ],
      },
    }),
  );
  assert.equal(search.length, 1);
  assert.equal(search[0]?.name, 'Dana Reed');
  assert.equal(search[0]?.title, 'Head of Customer Support');
  assert.match(search[0]?.linkedinUrl ?? '', /linkedin/);

  const enriched = parseEnrichedPerson(
    JSON.stringify({ name: 'Dana Reed', title: 'Head of Customer Support', email: 'dana@chime.com' }),
  );
  assert.equal(enriched?.email, 'dana@chime.com');
  assert.equal(parseEnrichedPerson(undefined), undefined);
});

test('the batched enrich parser reads a list of enriched people', () => {
  const people = parseEnrichedPeople(
    JSON.stringify({
      results: [
        { name: 'Dana Reed', url: 'https://www.linkedin.com/in/dana', email: 'dana@chime.com' },
        { name: 'Sam Ito', url: 'https://www.linkedin.com/in/sam', email: 'sam@chime.com' },
      ],
    }),
  );
  assert.equal(people.length, 2);
  assert.equal(people[1]?.email, 'sam@chime.com');
  assert.equal(parseEnrichedPeople(undefined).length, 0);
  assert.equal(parseEnrichedPeople('not json').length, 0);
});

test('the finder falls through to a second vendor when the first route fails', async () => {
  const vault = new MockAgentVault();
  const purchases: Array<{ what: string; amountUsd: number; url: string; vendor: string; phase: string; fallback: boolean }> = [];
  const session = await vault.vaultedLogin({ siteUrl: 'https://gateway.usebuy.ai', loginId: 'data-vendor' });

  // The primary search and primary enrich routes return a body the mock does not
  // know, so both settle as `unpaid` — the offline stand-in for a vendor outage.
  const finder = new VaultPaidPeopleFinder(vault, {
    search: {
      route: 'https://gateway.usebuy.ai/v1/social/linkedin/tools/ploid-linkedin-search',
      maxAmountUsd: '0.103',
      maxResults: 5,
      build: () => ({ unknownSearch: true }),
    },
    fallbackSearch: {
      route: BUY_ROUTES.apifyProfileSearch,
      maxAmountUsd: '0.103',
      maxResults: 5,
      build: (company, roles) => apifyProfileSearchBody([...roles, company].join(' '), 5),
    },
    enrich: {
      route: BUY_ROUTES.contactoutWorkEmail,
      maxAmountUsd: '0.523',
      build: () => ({ unknownEnrich: true }),
    },
    fallbackEnrich: {
      route: BUY_ROUTES.apifyProfileEnricher,
      maxAmountUsd: '0.203',
      batchSize: 10,
      buildBatch: (urls) => apifyProfileEnricherBody(urls),
    },
    sessionHandle: session.handle,
    onPurchase: (p) => purchases.push(p),
  });

  const contacts = await finder.findPeople('chime.com', ['Head of Customer Support'], 'Chime');
  // The fallback search found the people; the batched fallback enrich added emails.
  assert.equal(contacts.length, 5);
  assert.match(contacts[0]?.email ?? '', /@/);
  // Two paid calls: the fallback search, then one batched enrich for all 5.
  assert.equal(purchases.length, 2);
  assert.equal(purchases[0]?.url, BUY_ROUTES.apifyProfileSearch);
  assert.equal(purchases[1]?.url, BUY_ROUTES.apifyProfileEnricher);
  assert.equal(purchases[1]?.amountUsd, 0.203);
  // Each purchase names the vendor, the paid step and whether it was the fallback,
  // so a transcript can show which vendor served each step.
  assert.equal(purchases[0]?.vendor, 'apify');
  assert.equal(purchases[0]?.phase, 'search');
  assert.equal(purchases[0]?.fallback, true);
  assert.equal(purchases[1]?.vendor, 'apify');
  assert.equal(purchases[1]?.phase, 'enrich');
  assert.equal(purchases[1]?.fallback, true);
});

test('routeVendor names the vendor behind a Buy route', () => {
  assert.equal(routeVendor(BUY_ROUTES.linkedinSearch), 'ploid');
  assert.equal(routeVendor(BUY_ROUTES.contactoutWorkEmail), 'contactout');
  assert.equal(routeVendor(BUY_ROUTES.clayPerson), 'clay');
  assert.equal(routeVendor(BUY_ROUTES.apifyProfileEnricher), 'apify');
  // An unknown route still yields the route's own leading id segment, not a crash.
  assert.equal(routeVendor('https://gateway.usebuy.ai/v1/x/tools/mystery-tool'), 'mystery');
});

test('parseContacts reads both shapes and refuses junk', () => {
  assert.equal(parseContacts(JSON.stringify({ contacts: [{ name: 'A', domain: 'x.test' }] })).length, 1);
  assert.equal(parseContacts(JSON.stringify([{ name: 'B', domain: 'y.test' }])).length, 1);
  assert.equal(parseContacts(undefined).length, 0);
  assert.throws(() => parseContacts('not json'), /non-JSON/);
});

test('the Hunter vendor maps a domain search to contacts and prefers the ICP roles', () => {
  const payload = {
    data: {
      domain: 'chime.com',
      organization: 'Chime',
      emails: [
        { first_name: 'Dana', last_name: 'Reed', position: 'Head of Customer Support', value: 'dana@chime.com', linkedin: 'https://linkedin.com/in/dana' },
        { first_name: 'Sam', last_name: 'Ito', position: 'Staff Engineer', value: 'sam@chime.com' },
        { first_name: 'Lee', last_name: 'Okafor', position: 'VP Operations', value: 'lee@chime.com' },
      ],
    },
  };
  const contacts = mapHunterContacts(payload, 'chime.com', ['Head of Customer Support', 'VP Operations']);
  assert.equal(contacts.length, 2);
  assert.equal(contacts[0]?.company, 'Chime');
  assert.equal(contacts[0]?.name, 'Dana Reed');
  assert.equal(contacts[0]?.email, 'dana@chime.com');
  assert.match(contacts[0]?.linkedinUrl ?? '', /linkedin/);
  // The engineer is filtered out by the ICP roles.
  assert.equal(contacts.some((c) => c.email === 'sam@chime.com'), false);
});

test('the Hunter vendor falls back to the top contacts when no role matches', () => {
  const payload = { data: { organization: 'X', emails: [{ first_name: 'A', position: 'Engineer' }, { first_name: 'B', position: 'Designer' }] } };
  const contacts = mapHunterContacts(payload, 'x.test', ['Head of Support']);
  assert.equal(contacts.length, 2);
  assert.equal(contacts[0]?.domain, 'x.test');
});

test('the seller records a settlement with the payer and the PayTo address', () => {
  const config = {
    network: 'mainnet',
    payTo: '0x1111111111111111111111111111111111111111' as const,
    priceUsd: '0.25',
    asset: 'USDC',
    facilitatorUrl: 'https://api.x402.celo.org',
    apiKey: 'k',
    path: '/cohort',
  };
  const row = settlementEntry(config, NETWORKS.mainnet, {
    transaction: '0xabc',
    payer: '0x2222222222222222222222222222222222222222',
    amount: '250000',
  });
  assert.equal(row.kind, 'x402-settlement-received');
  assert.equal(row.txHash, '0xabc');
  assert.match(row.note ?? '', /0x2222222222222222222222222222222222222222/);
  assert.match(row.url ?? '', /celoscan\.io\/tx\/0xabc/);
});

test('buy routes resolve from the Buy variables', () => {
  const prev = { ...process.env };
  try {
    for (const k of ['BUY_INFERENCE_ROUTE', 'X402_INFERENCE_ENDPOINT', 'AGENT_VAULT_DATA_ROUTE', 'BUY_DATA_ROUTE']) {
      delete process.env[k];
    }
    assert.equal(inferenceRoute(), undefined);
    assert.equal(dataRoute(), undefined);
    process.env.BUY_INFERENCE_ROUTE = 'https://gateway.usebuy.ai/v1/infer';
    process.env.BUY_DATA_ROUTE = 'https://gateway.usebuy.ai/v1/people';
    assert.equal(inferenceRoute(), 'https://gateway.usebuy.ai/v1/infer');
    assert.equal(dataRoute(), 'https://gateway.usebuy.ai/v1/people');
    assert.equal(isBuyRoute('https://gateway.usebuy.ai/v1/infer'), true);
    assert.equal(isBuyRoute('https://example.com/x'), false);
  } finally {
    process.env = prev;
  }
});
