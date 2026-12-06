# Manager agent

The orchestrator. It receives a target ICP description, fans work out to the Enrichment and People-finder agents, gates Messenger output behind human review, and owns the money: it holds the **Altana session key** (spend cap + contract allowlist + expiry) that all crew spending flows through. The Manager is registered on **ERC-8004** (on-chain agent identity) and appends its **ERC-8021 attribution tag** to every transaction it sends.

**Interface (planned):** `run_cohort(icp, limit) -> cohort_id`; `approve_draft(draft_id)`; `reject_draft(draft_id)`. Implementation TBD — this module is a scaffold.
