# Prospect Crew (working title)

**Concept:** A multi-agent prospecting crew that finds companies matching an ideal customer profile, enriches them with paid per-request data, finds the right people, and produces human-reviewed outreach drafts — paying for everything itself, on-chain, on Celo.

## Tracks entered

- **Agent Vault** — vaulted card purchase of a data-tool credit pack on a regular website; vaulted login to fetch the tool's API key.
- **Altana** — all agent spending flows through an Altana session-key wallet with a spend cap, contract allowlist, and expiry.

## The crew

| Agent | Responsibility |
|---|---|
| [Manager](agents/manager/README.md) | Orchestrator; holds the Altana session key; ERC-8004-registered; applies the ERC-8021 attribution tag to its transactions. |
| [Enrichment](agents/enrichment/README.md) | ICP-fit scoring; pays per-request over x402 via the `buy` CLI. |
| [People finder](agents/people_finder/README.md) | Proxycurl client; API key retrieved via an Agent Vault vaulted login. |
| [Messenger](agents/messenger/README.md) | Personalized first-touch drafts into a review queue only — never auto-sends. |

## Architecture

```
TODO: architecture diagram (Manager -> Enrichment / People finder -> Messenger,
Altana session-key wallet, Agent Vault card+login, x402 payments, Celo mainnet)
```

## Evidence

| # | Claim | Tx hash | Celoscan | 8004scan |
|---|-------|---------|----------|----------|
| 1 | TODO: ERC-8004 agent registration | — | — | — |
| 2 | TODO: x402 paid inference call | — | — | n/a |
| 3 | TODO: Agent Vault card purchase | — | — | n/a |
| 4 | TODO: Altana session-key spend (cap enforced) | — | — | n/a |

Judges verify every row from the public Celo RPC — see [evidence/README.md](evidence/README.md) and [scripts/verify.sh](scripts/verify.sh).

## Docs

- [docs/DEMO.md](docs/DEMO.md) — judge runbook (do X, see Y).
- [docs/FRESHNESS.md](docs/FRESHNESS.md) — new code vs. pre-existing reference declaration.
- [docs/reference/](docs/reference/) — distilled pattern notes (labeled pre-existing reference).

## Demo video

TODO: link to demo video.
