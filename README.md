# BD Crew

**Concept:** A multi-agent prospecting crew that finds companies matching an ideal customer profile, enriches them with paid per-request data, finds the right people, and produces human-reviewed outreach drafts — paying for everything itself, on-chain, on Celo.

It is itself open for business: clients commission a cohort by paying over **x402**.

## Tracks entered

- **Agent Vault** — the agent acts on a regular website without holding a credential: a vaulted login to a data vendor's dashboard (mock tokens in, real values substituted by the vault), plus an agent-wallet payment from the vault.
- **Altana** — all agent spending flows through an Altana session-key wallet with an on-chain spend cap, call allowlist, and expiry. The SDK sets the ERC-8021 tag on those transactions.

## The crew

| Agent | Responsibility | Code |
|---|---|---|
| Manager | Orchestrator; holds the Altana session key; ERC-8004-registered; applies the ERC-8021 attribution tag. | `src/agents/manager/orchestrator.ts` |
| Enrichment | ICP-fit scoring; pays per-request over x402 for inference/data. | `src/agents/enrichment/score.ts` |
| People finder | Contact discovery; API key retrieved via an Agent Vault vaulted login. | `src/agents/people_finder/proxycurl.ts` |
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
                 x402 paid calls   vaulted card +   vaulted login →   drafts → review
                 (buyer loop)      vaulted login    Proxycurl key     queue (human sends)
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

## Quickstart

```bash
npm install
cp .env.example .env          # fill in the values; leave secrets in .env only

npm run check                 # typecheck
npm test                      # pure-logic tests (no network)
npm run register -- --dry-run # show the ERC-8004 plan; sends nothing
npm run demo                  # ONE narrated end-to-end run -> .state/demo_transcript.md
npm run altana:setup -- --quote  # what the Altana session grant would cost; sends nothing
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
