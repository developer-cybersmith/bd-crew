# Enrichment agent

Scores candidate companies for ICP fit. **ICP:** voice-AI customer-automation product selling to **neobanks and credit-card processors**. Signals checked: digital-first card product, support-call exposure (high inbound call volume), hiring for support/collections roles, funding stage. Enrichment pays for inference and data **per-request over x402** on Celo mainnet via the `buy` CLI, with a hard per-payment cap (see [docs/reference/x402-buyer-loop.md](../../docs/reference/x402-buyer-loop.md)).

**Implementation:** `src/agents/enrichment/score.ts` (`scoreCompany` deterministic rubric + `scoreCandidate` with optional paid inference over x402).
