# Freshness declaration

Hackathon rule: submission code must be written from **20 Nov 2026**.

## New work (submission code)

Everything in this repo **except** `docs/reference/` is new work created for this hackathon:

- `src/lib/` — shared library: env, errors, structured logging, Celo network/token constants, the signing wallet with ERC-8021 attribution, the budget guard, and the evidence ledger.
- `src/integrations/` — ERC-8004 identity (`erc8004.ts`), the x402 buyer loop (`x402/buyer.ts`), the x402 seller endpoint (`x402/seller.ts`), the Altana integration (owner side `altana/client.ts`, agent side `altana/session.ts`), and the Agent Vault client (`agentvault/client.ts`). The Altana and Agent Vault clients drive the sponsors' real SDKs (`@altananetwork/sdk`, `@agentvault/playwright`) with an offline mock fallback selected by env.
- `src/agents/` — the four agent modules: Manager orchestrator, Enrichment ICP scoring, People finder, Messenger drafts.
- `scripts/*.ts` (+ thin `.sh` wrappers), `tests/` — register / altana-setup / run / verify entrypoints and pure-logic tests.
- `data/candidates.json` — a seed candidate list (Ravi owns the real one).
- `package.json`, `tsconfig.json`, `evidence/`, `README.md`, `docs/DEMO.md`, `.env.example` — submission scaffolding.

The `agents/*/README.md` and `integrations/*/README.md` intent documents are kept from the scaffold; the implementations live under `src/`.

## Pre-existing reference (NOT submission code)

`docs/reference/` contains distilled notes from earlier, unrelated work. Each file there is labeled **PRE-EXISTING REFERENCE — pattern only, not submission code**. These files inform the design but are not themselves part of the submission, and no code is copied from them.

| File | Origin | What it contributes |
|------|--------|---------------------|
| `docs/reference/x402-buyer-loop.md` | Earlier local x402 experiment script | The quote → price-guard → pay → report payment loop pattern. |
| `docs/reference/celo-mainnet-notes.md` | Notes from a previous Celo hackathon entry (before this hackathon window) | Celo mainnet facts: facilitator behavior, x402 v1/v2 differences, ERC-8004/8021 patterns, token addresses. |
