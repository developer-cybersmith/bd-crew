# Manager agent

The orchestrator. It receives a target ICP description, fans work out to the Enrichment and People-finder agents, gates Messenger output behind human review, and owns the money: it holds the **Altana session key** (spend cap + contract allowlist + expiry) that all crew spending flows through. The Manager is registered on **ERC-8004** (on-chain agent identity) and appends its **ERC-8021 attribution tag** to every transaction it sends.

**Implementation:** `src/agents/manager/orchestrator.ts` (`runCohort`, `approveDraft`, `rejectDraft`).
