# Freshness declaration

Hackathon rule: submission code must be written from **20 Nov 2026**.

## New work (submission code)

Everything in this repo **except** `docs/reference/` is new work created for this hackathon:

- `agents/` — the four agent modules (Manager, Enrichment, People finder, Messenger). Currently scaffolds; implementations land during the build phase.
- `integrations/` — Agent Vault, Altana, x402, ERC-8004 integration modules.
- `scripts/` — register / run / verify entrypoints.
- `evidence/`, `README.md`, `docs/DEMO.md`, `.env.example` — submission scaffolding.

## Pre-existing reference (NOT submission code)

`docs/reference/` contains distilled notes from earlier, unrelated work. Each file there is labeled **PRE-EXISTING REFERENCE — pattern only, not submission code**. These files inform the design but are not themselves part of the submission, and no code is copied from them.

| File | Origin | What it contributes |
|------|--------|---------------------|
| `docs/reference/x402-buyer-loop.md` | Earlier local x402 experiment script | The quote → price-guard → pay → report payment loop pattern. |
| `docs/reference/celo-mainnet-notes.md` | Notes from a previous Celo hackathon entry (before this hackathon window) | Celo mainnet facts: facilitator behavior, x402 v1/v2 differences, ERC-8004/8021 patterns, token addresses. |
