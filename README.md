# BD Crew

**Concept:** A multi-agent prospecting crew that finds companies matching an ideal customer profile, enriches them with paid per-request data, finds the right people, and produces human-reviewed outreach drafts — paying for everything itself, on-chain, on Celo.

It is itself open for business: clients commission a cohort by paying over **x402**.

## Tracks entered

- **Agent Vault** — the agent acts on a regular website without holding a credential,
  and both Agent Vault primitives are load-bearing for the core job:
  1. a **vaulted login** to the data vendor's dashboard (mock tokens in, real
     email/password/TOTP substituted by the vault), which returns a non-secret
     session handle, and
  2. an **agent-wallet purchase** of the contact data, scoped to that session.
  Remove the vault and the crew has no session handle and no card, so the vendor
  refuses the data.
- **Altana** — the crew's on-chain spending authority: a session-key wallet with an
  on-chain spend cap, a call allowlist and an expiry. The cap is enforced on-chain
  for every transaction the Altana wallet signs (the x402 inference payments and
  transfers), and the crew's local budget guard mirrors it. The SDK sets the
  ERC-8021 tag on those transactions.

### Two money rails, on purpose

The crew uses two rails because the two sponsors own two different things:

| Rail | Who holds it | What it pays for | Why it is the only way |
|---|---|---|---|
| Agent Vault card rail | the vault (crew holds no card) | the vendor's contact data | no card **and** no session handle → no data |
| Altana wallet rail | the session key (on-chain cap) | x402 inference + any transfer | no session key → no on-chain spend, no client cap |

The local budget guard that gates the vault spend is **clamped to the Altana
session's remaining cap** in `managerFromEnv`, so the two rails share one client
budget. Be precise about what that is: the chain enforces the cap only on
transactions signed by the Altana wallet; for the vault's off-chain data purchase
the clamp is a **local mirror** of the cap, not on-chain enforcement.

## The crew

| Agent | Responsibility | Code |
|---|---|---|
| Manager | Orchestrator; holds the Altana session key; ERC-8004-registered; applies the ERC-8021 attribution tag. | `src/agents/manager/orchestrator.ts` |
| Enrichment | ICP-fit scoring; pays per-request over x402 for inference/data. | `src/agents/enrichment/score.ts` |
| People finder | Contact discovery: vaulted login to the vendor, then a vault-wallet purchase scoped to that session. | `src/agents/people_finder/vault_data.ts` |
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
                 (buyer loop)      + vault wallet   vault wallet      queue (human sends)
                                   payment          payment scoped
                                                    to the session
                            └──────────────┴───────────────┴───────────────┘
                                              ▼
                                  cohort report + evidence ledger
```

## Evidence

| # | Claim | Tx hash | Celoscan | 8004scan |
|---|-------|---------|----------|----------|
| 1 | TODO: ERC-8004 agent registration | — | — | — |
| 2 | TODO: x402 paid inference call | — | — | n/a |
| 3 | TODO: Agent Vault card purchase | — | — | n/a |
| 4 | TODO: Altana session-key spend (cap enforced) | — | — | n/a |

Judges verify every row from the public Celo RPC — see [evidence/README.md](evidence/README.md) and [`scripts/verify.sh`](scripts/verify.sh) (read-only, no API key).

## Compliance and data

Person-level contact data is **bought** from a commercial vendor's authenticated
API — **Hunter.io** Domain Search by default — and nothing is scraped. The crew
minimises (only the ICP's roles, only domains that passed), never auto-sends
(every draft is human-approved), and honours the vendor's terms. The full basis —
controller, lawful basis, a legitimate-interests balancing test, retention and the
vendor-fallback order — is in [docs/DATA_SOURCING.md](docs/DATA_SOURCING.md).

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

TODO: link to demo video.
