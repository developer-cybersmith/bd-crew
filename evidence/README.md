# Evidence

Every claim the submission makes is anchored to a Celo mainnet transaction (or a replayable artifact). **Judges verify independently from the public Celo RPC** (`https://forno.celo.org`) — no API keys, no trust in us: run [../scripts/verify.sh](../scripts/verify.sh), or paste any hash below into <https://celoscan.io>.

| # | Claim | Tx hash | Celoscan | 8004scan |
|---|-------|---------|----------|----------|
| 1 | ERC-8004 registration of the Manager agent (tagged) | `0x47d4b373cc0f6ec3a2c65dce333e0f60f0e362e5f5a42203f6dcf0283ffbb935` | [celoscan](https://celoscan.io/tx/0x47d4b373cc0f6ec3a2c65dce333e0f60f0e362e5f5a42203f6dcf0283ffbb935) | [10329](https://8004scan.io/agents/celo/10329) |
| 2 | ERC-8004 registrations of enrichment 10330, people_finder 10331, messenger 10332 (tagged) | `0x9cb662a1d1b29603f08e8ae710f2adb7f97cf6caefd7539c44086391e98729ca`, `0x6e4d661331d8a516613bf28c3146997e29a3f6f04b11886cc31f526c65d8ecf4`, `0x5f39bc3c3dfb0b48d9ca8b18c199931f30434049bebb7d7852bc7783f3015ed3` | [celoscan](https://celoscan.io/tx/0x9cb662a1d1b29603f08e8ae710f2adb7f97cf6caefd7539c44086391e98729ca) | [10330](https://8004scan.io/agents/celo/10330) |
| 3 | Altana session granted: $50/day USDC cap, allowlist, expiry 2026-12-09 07:56 UTC | `0x7f5bb90b75ec09206e71046fb911bf0c930fb60d7b2e0e382a8aca58f002ca36` | [celoscan](https://celoscan.io/tx/0x7f5bb90b75ec09206e71046fb911bf0c930fb60d7b2e0e382a8aca58f002ca36) | n/a |
| 4 | x402 approvals for the session — USDC checker, Permit2 checker, Permit2 allowance (tagged) | `0x68e91981963a2b74da0260098b1fc08330cd91435a61dc1e8c1048465077f2c3`, `0x7d536c46e4fa6e967b891cf11d21ccd66d77bf9862a22b352be2e520d5f032c1`, `0x5bbf02e06b12c5ce9aaa55634f098883b2715d6d2231de92def2b394e8b7e644` | [celoscan](https://celoscan.io/tx/0x68e91981963a2b74da0260098b1fc08330cd91435a61dc1e8c1048465077f2c3) | n/a |
| 5 | Client paid a real 0.25 USDC cohort fee over x402 (settlement received) | `0x48b9f6d58f19eeb60d24c1910d51f86a7c67ce6f7f529d354d92a9b370b80228` | [celoscan](https://celoscan.io/tx/0x48b9f6d58f19eeb60d24c1910d51f86a7c67ce6f7f529d354d92a9b370b80228) | n/a |
| 6 | Two further live mainnet cohorts (video takes) | `0x38a0aa99d3d3ec4a1bc5d9c90a169893d51fac2fb218930f072d233cc503d167`, `0xfcb7df6b6ba774b5674a73c2c827d8fb74013d51a89264063871927f693efaf7` | [celoscan](https://celoscan.io/tx/0xfcb7df6b6ba774b5674a73c2c827d8fb74013d51a89264063871927f693efaf7) | n/a |
| 7 | TODO: Agent Vault vaulted-card purchase of data-tool credit pack | — | — | n/a |
| 8 | TODO: Agent Vault vaulted login retrieving the API key (artifact: session recording) | — | — | n/a |
| 9 | TODO: Altana session-key spend with cap/allowlist/expiry enforced | — | — | n/a |

Full ledger: [rows.jsonl](rows.jsonl) — one JSON row per claim, checked by `npm run verify` (read-only, re-reads every hash from the public RPC).

Notes:

- x402 settlement transactions are submitted by the Celo facilitator, so the crew's ERC-8021 attribution tag does **not** appear on them; the payer is visible via the stablecoin `Transfer` event. See [../docs/reference/celo-mainnet-notes.md](../docs/reference/celo-mainnet-notes.md).
- Non-transaction evidence (checkout recordings, review-queue screenshots) will be linked here as artifacts.
