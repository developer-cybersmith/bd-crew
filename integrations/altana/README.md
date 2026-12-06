# Altana integration

What it does here: the Manager's spending key is an **Altana session-key wallet** scoped with:

- a **spend cap** (total and/or per-transaction USDC limit),
- a **contract allowlist** (only the x402 facilitator, USDC token contract, and approved endpoints),
- an **expiry** (the key dies after the demo window even if leaked).

Every on-chain payment the crew makes is signed under this session key, so a compromised agent cannot exceed the cap, call a non-allowlisted contract, or transact after expiry.

Docs: <https://docs.altana.network>

**Status:** implemented — `src/integrations/altana/session.ts`. It signs with the session key and mirrors the cap/allowlist/expiry locally so a disallowed spend fails before it is signed; session spends are ERC-8021 tagged. The on-chain grant and the one-transaction revoke are Altana SDK calls (the owner side) and are the remaining hook to wire.
