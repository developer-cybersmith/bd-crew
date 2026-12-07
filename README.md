# BD Crew

**Concept:** A multi-agent prospecting crew that finds companies matching an ideal customer profile, enriches them with paid per-request data, finds the right people, and produces human-reviewed outreach drafts — paying for everything itself, on-chain, on Celo.

It is itself open for business: clients commission a cohort by paying over **x402**.

## Tracks entered

- **Agent Vault** — the agent acts on a regular website without holding a credential,
  and both Agent Vault primitives are load-bearing for the core job:
  1. a **vaulted login** to the vendor's regular website (mock tokens in, real
     email/password/TOTP substituted by the vault), which returns a non-secret
     session handle the paid calls require, and
  2. an **agent-wallet payment** of the contact data from Buy's real x402 routes.
  The crew holds no funds, no card and no key, so it **cannot settle a 402 without
  the vault**: remove the vault and the data is never served. (This says the crew
  cannot pay on its own; it is not a claim that no other party could.) Separately,
  a crew policy refuses to buy until the login has returned a live session handle.
- **Altana** — the crew's on-chain spending authority: a session-key wallet with an
  on-chain spend cap, a call allowlist and an expiry. The cap is enforced on-chain
  for every transaction the Altana wallet signs (the x402 payments and
  transfers), and the crew's local budget guard mirrors it. The SDK sets the
  ERC-8021 tag on those transactions.

### Two money rails, on purpose

The crew uses two rails because the two sponsors own two different things:

| Rail | Who holds it | What it pays for | Why it is load-bearing |
|---|---|---|---|
| Agent Vault wallet rail | the vault (crew holds no card, key or funds) | Buy's x402 data routes | with no vault the crew cannot settle the 402, so no data |
| Altana wallet rail | the session key (on-chain cap) | the on-chain transfers the crew signs | with no session key there is no on-chain spend and no client cap |

The local budget guard that gates the vault spend is **clamped to the Altana
session's remaining cap** in `managerFromEnv`, so the two rails share one client
budget. Be precise about what that is: the chain enforces the cap only on
transactions signed by the Altana wallet; for the vault's off-chain data purchase
the clamp is a **local mirror** of the cap, not on-chain enforcement.

### Employee enrichment over Buy's real routes

The people finder does not scrape. It buys employee data from Buy's published x402
routes (read from `GET https://gateway.usebuy.ai/v1/catalog`), in two paid steps:

| Step | Route | Input → output | Price |
|---|---|---|---|
| Search | `monid.linkedin.ploid.linkedin-search` | company + ICP roles → people | $0.023 / $0.103 / $0.203 (1 / 5 / 10 results) |
| Enrich | `monid.linkedin.contactout.v1-linkedin-enrich-work-email` | profile URL → profile + work email | $0.523 per call |
| Enrich (cheaper) | `monid.linkedin.clay.enrichment-person` | profile URL or email → profile + history | $0.067 per call |
| Search (fallback) | `monid.linkedin.apify.harvestapi-linkedin-profile-search-by-services` | keyword (roles + company) → profiles | $0.023 / $0.103 / $0.203 |
| Enrich (fallback) | `monid.linkedin.apify.dev-fusion-linkedin-profile-scraper` | up to 10 profile URLs → profiles + emails | $0.023 / $0.103 / $0.203 per batch |

Each step holds a **second vendor route**. The fallback search runs only when the
first finds no people or fails; the fallback enrich fills the emails the first
enrich missed, and one batched call covers up to 10 people — far cheaper. So one
vendor outage does not lose the run.

Each call is an HTTP 402 the vault wallet answers. An unpaid request returns the
402 and **no data** (reproduce: `curl -s -o /dev/null -w '%{http_code}' -X POST
https://gateway.usebuy.ai/v1/social/linkedin/tools/ploid-linkedin-search` → `402`).
`monid.linkedin.apify.harvestapi-linkedin-company-employees` would do it in one
call but Buy lists it as unavailable, so the crew does not depend on it.
`src/integrations/buy/routes.ts` holds the route specs and the pure body builders;
`src/agents/people_finder/vault_data.ts` runs the steps.

## The crew

| Agent | Responsibility | Code |
|---|---|---|
| Manager | Orchestrator; holds the Altana session key; ERC-8004-registered; applies the ERC-8021 attribution tag. | `src/agents/manager/orchestrator.ts` |
| Enrichment | ICP-fit scoring against the deterministic rubric. | `src/agents/enrichment/score.ts` |
| People finder | Employee enrichment: vaulted login, then a paid search + a per-person enrich over Buy's x402 routes. | `src/agents/people_finder/vault_data.ts` |
| Messenger | First-touch drafts into a review queue only — never auto-sends. | `src/agents/messenger/draft.ts` |

## Architecture

```
client ──x402 (USDC/USA₮, Celo mainnet)──▶ seller endpoint (src/integrations/x402/seller.ts)
                                              │  settled by the Celo facilitator
                                              ▼
                                     MANAGER (Altana session key: cap + allowlist + expiry)
                            ┌──────────────┬───────────────┬───────────────┐
                            ▼              ▼               ▼               ▼
                    ENRICHMENT      Agent Vault      PEOPLE FINDER     MESSENGER
                 x402 paid calls   vaulted login    vaulted login →   drafts → review
                 (buyer loop)      + vault-wallet   paid search +     queue (human sends)
                                   payment          per-person enrich
                                                    on Buy routes
                            └──────────────┴───────────────┴───────────────┘
                                              ▼
                                  cohort report + evidence ledger
```

## Evidence

Everything below is on **Celo mainnet** (chain 42220) and was sent tagged
before any other counted transaction. `npm run verify` re-reads each hash from
the public RPC.

| # | Claim | Tx hash |
|---|-------|---------|
| 1 | ERC-8004 registrations: manager 10329, enrichment 10330, people_finder 10331, messenger 10332 | `0x47d4b373cc0f6ec3a2c65dce333e0f60f0e362e5f5a42203f6dcf0283ffbb935`, `0x9cb662a1d1b29603f08e8ae710f2adb7f97cf6caefd7539c44086391e98729ca`, `0x6e4d661331d8a516613bf28c3146997e29a3f6f04b11886cc31f526c65d8ecf4`, `0x5f39bc3c3dfb0b48d9ca8b18c199931f30434049bebb7d7852bc7783f3015ed3` — all tagged |
| 2 | Altana session granted to the Manager: $50/day USDC cap, allowlist, expires 2026-12-09 07:56 UTC | `0x7f5bb90b75ec09206e71046fb911bf0c930fb60d7b2e0e382a8aca58f002ca36` |
| 3 | x402 approvals for the session (USDC checker, Permit2 checker, Permit2 allowance) — tagged | `0x68e91981963a2b74da0260098b1fc08330cd91435a61dc1e8c1048465077f2c3`, `0x7d536c46e4fa6e967b891cf11d21ccd66d77bf9862a22b352be2e520d5f032c1`, `0x5bbf02e06b12c5ce9aaa55634f098883b2715d6d2231de92def2b394e8b7e644` |
| 4 | Buyer paid a real 0.25 USDC cohort fee over x402 (first mainnet cohort) | `0x48b9f6d58f19eeb60d24c1910d51f86a7c67ce6f7f529d354d92a9b370b80228` |
| 5 | Second and third live mainnet cohorts (video takes) | `0x38a0aa99d3d3ec4a1bc5d9c90a169893d51fac2fb218930f072d233cc503d167`, `0xfcb7df6b6ba774b5674a73c2c827d8fb74013d51a89264063871927f693efaf7` |

Full ledger: `evidence/rows.jsonl` (241 rows across the testnet rehearsals and
the mainnet run). Judges verify every row from the public Celo RPC — see
[evidence/README.md](evidence/README.md) and `npm run verify` (read-only, no
API key; it checks each hash on both networks and the ERC-8004 identities on
each registry).

## Compliance and data

Person-level contact data is **bought**, never scraped. The default path buys it
from **Buy's hosted vendor routes** (Ploid people search + ContactOut/Clay
enrichment); when the vault path is off, the fallback is **Hunter.io** Domain
Search. The crew minimises (only the ICP's roles, only companies that passed),
never auto-sends (every draft is human-approved), and honours the vendors' terms.
The full basis — controller, lawful basis, a legitimate-interests balancing test,
retention and the vendor order — is in
[docs/DATA_SOURCING.md](docs/DATA_SOURCING.md).

## Attribution

Every transaction the crew sends directly carries the **ERC-8021** tag (via the
Altana SDK's `appCode`), and the crew's four agents are registered on **ERC-8004**
*tagged and before anything else*. x402 settlements are submitted by the
facilitator, so they carry no tag; those are attributed through the crew's
registered **PayTo** address instead. `npm run verify` checks each ledger row and,
for x402 rows, that the payer is the Altana session wallet.

## Quickstart

```bash
npm install
cp .env.example .env          # fill in the values; leave secrets in .env only

npm run check                 # typecheck
npm test                      # pure-logic tests (no network)
npm run register -- --dry-run # show the ERC-8004 plan; sends nothing
npm run demo                  # ONE narrated end-to-end run -> .state/demo_transcript.md
npm run assets                # render docs/assets/demo.html + screenshot + docs/ASSETS.md
npm run altana:setup -- --quote  # what the Altana session grant would cost; sends nothing
npm run altana:kill           # the cap refuses, the allowlist refuses, then one-tx revoke
npm run cohort -- --limit 4   # the same cohort flow, report only
npm run seller                # the paid x402 cohort endpoint
npm run verify                # re-check every evidence hash from public RPC
```

`npm run demo` is the whole product in one command: commission → ICP score →
contacts → drafts → approve/reject gate → transcript + evidence. It runs with
**zero config**: with no `ALTANA_SESSION_KEY` it uses a derived rehearsal session
(no on-chain authority) and the offline Agent Vault mock, so the entire flow is
exercisable before any secret exists. Set the secrets and grant a session to make
the same flow spend on-chain.

**Live path, in order:**

1. `npm run register` — the four ERC-8004 identities; tagged (needs `CELO_ATTRIBUTION_TAG`).
2. `npm run altana:setup` — create the Altana wallet, grant the Manager's session
   (cap + call allowlist + expiry), make the two x402 approvals, save the key-less session.
3. Fund the wallet with a little USDC for relay fees.
4. `npm run cohort` — now every spend runs under the on-chain session key.
5. `npm run altana:setup -- --revoke` — one transaction kills the session.

**GOLDEN RULE:** nothing goes on-chain until `CELO_ATTRIBUTION_TAG` is set. A tag cannot be added retroactively, so `scripts/00_register.ts` refuses to run without it, and `appendAttribution` throws rather than send an untagged transaction.

**Attribution scope (exact).** The crew tags every transaction **it sends itself**: the ERC-8004 registrations, and every Altana `execute` call (session grant, both x402 approvals, transfers). The Altana SDK appends the tag on each of those — this entry's code plus `altana` — and a multi-code tag containing our code is the intended form (Altana's own MCP sends `altana,altana_mcp`). **x402 settlements carry no tag**: the facilitator submits them, without calldata of ours. Those are evidenced payer-side and counted through the registered PayTo address.

## Layout

| Path | What it is |
|---|---|
| `src/lib/` | Shared: env, errors, logging, network/token constants, wallet + ERC-8021 attribution, budget guard, evidence ledger. |
| `src/integrations/erc8004.ts` | ERC-8004 identity: registration file → `data:` URI → tagged `register` → agent id. |
| `src/integrations/x402/buyer.ts` | x402 buyer loop: quote → cap-guard → pay → report the settlement. |
| `src/integrations/x402/seller.ts` | x402 seller: Hono + `@x402/hono` paid `/cohort` endpoint. |
| `src/integrations/altana/client.ts` | Altana owner side: create wallet, grant/approve/revoke the session, persist it key-less. |
| `src/integrations/altana/session.ts` | Altana agent side: the scoped-spend port. Real driver (`@altananetwork/sdk`) + offline mirror. |
| `src/integrations/agentvault/client.ts` | Agent Vault: vaulted login + agent-wallet pay (`@agentvault/playwright`) + offline mock. |
| `agents/*/README.md` | Per-agent intent (kept from the scaffold). |
| `docs/` | Brief, demo runbook, freshness declaration, reference pattern notes. |

## Status

See [docs/FRESHNESS.md](docs/FRESHNESS.md) for what is new code vs. pre-existing reference, [docs/BRIEF.md](docs/BRIEF.md) for scope, and [docs/SUBMISSION.md](docs/SUBMISSION.md) for the ready-to-paste Loops field values.

## Demo video

- **Mainnet** — `docs/assets/demo-mainnet.mp4`: the checkout page on Celo mainnet, a live 402 → 0.25 USDC settlement (`0xfcb7df6b…efaf7`), the transaction on the block explorer, and the crew's full run page.
- **Testnet rehearsal** — `docs/assets/demo-testnet.mp4`: the same flow on Celo Sepolia.
