# Altana integration

What it does here: the Manager's spending key is an **Altana session-key wallet** scoped with:

- a **spend cap** (total and/or per-transaction USDC limit),
- a **contract allowlist** (only the x402 facilitator, USDC token contract, and approved endpoints),
- an **expiry** (the key dies after the demo window even if leaked).

Every on-chain payment the crew makes is signed under this session key, so a compromised agent cannot exceed the cap, call a non-allowlisted contract, or transact after expiry.

Docs: <https://docs.altana.network>

**Status:** not yet integrated.
