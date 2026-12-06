# Evidence

Every claim the submission makes is anchored to a Celo mainnet transaction (or a replayable artifact). **Judges verify independently from the public Celo RPC** (`https://forno.celo.org`) — no API keys, no trust in us: run [../scripts/verify.sh](../scripts/verify.sh), or paste any hash below into <https://celoscan.io>.

| # | Claim | Tx hash | Celoscan | 8004scan |
|---|-------|---------|----------|----------|
| 1 | TODO: ERC-8004 registration of the Manager agent | — | — | — |
| 2 | TODO: x402 paid inference call (per-request, capped) | — | — | n/a |
| 3 | TODO: Agent Vault vaulted-card purchase of data-tool credit pack | — | — | n/a |
| 4 | TODO: Agent Vault vaulted login retrieving the API key (artifact: session recording) | — | — | n/a |
| 5 | TODO: Altana session-key spend with cap/allowlist/expiry enforced | — | — | n/a |

Notes:

- x402 settlement transactions are submitted by the Celo facilitator, so the crew's ERC-8021 attribution tag does **not** appear on them; the payer is visible via the stablecoin `Transfer` event. See [../docs/reference/celo-mainnet-notes.md](../docs/reference/celo-mainnet-notes.md).
- Non-transaction evidence (checkout recordings, review-queue screenshots) will be linked here as artifacts.
