# BD Crew

**Concept:** A multi-agent prospecting crew that finds companies matching an ideal customer profile, enriches them with paid per-request data, finds the right people, and produces human-reviewed outreach drafts — paying for everything itself, on-chain, on Celo.

It is itself open for business: clients commission a cohort by paying over **x402**.

## Tracks entered

- **Agent Vault** — vaulted card purchase of a data-tool credit pack on a regular website; vaulted login to fetch the tool's API key.
- **Altana** — all agent spending flows through an Altana session-key wallet with a spend cap, contract allowlist, and expiry.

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
npm run cohort -- --limit 4   # offline rehearsal with the mock drivers
npm run seller                # the paid x402 cohort endpoint
npm run verify                # re-check every evidence hash from public RPC
```

**GOLDEN RULE:** nothing goes on-chain until `CELO_ATTRIBUTION_TAG` is set. A tag cannot be added retroactively, so `scripts/00_register.ts` refuses to run without it, and `appendAttribution` throws rather than send an untagged transaction.

## Layout

| Path | What it is |
|---|---|
| `src/lib/` | Shared: env, errors, logging, network/token constants, wallet + ERC-8021 attribution, budget guard, evidence ledger. |
| `src/integrations/erc8004.ts` | ERC-8004 identity: registration file → `data:` URI → tagged `register` → agent id. |
| `src/integrations/x402/buyer.ts` | x402 buyer loop: quote → cap-guard → pay → report the settlement. |
| `src/integrations/x402/seller.ts` | x402 seller: Hono + `@x402/hono` paid `/cohort` endpoint. |
| `src/integrations/altana/session.ts` | Altana session-key wallet: local mirror of the on-chain cap/allowlist/expiry. |
| `src/integrations/agentvault/client.ts` | Agent Vault: vaulted checkout + vaulted login. |
| `agents/*/README.md` | Per-agent intent (kept from the scaffold). |
| `docs/` | Brief, demo runbook, freshness declaration, reference pattern notes. |

## Status

See [docs/FRESHNESS.md](docs/FRESHNESS.md) for what is new code vs. pre-existing reference, and [docs/BRIEF.md](docs/BRIEF.md) for scope.

## Demo video

TODO: link to demo video.
