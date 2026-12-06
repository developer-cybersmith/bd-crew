# Demo runbook (judges)

Format: **do X → see Y**. Every on-chain "see" is independently verifiable via [../scripts/verify.sh](../scripts/verify.sh) or celoscan.io.

## 0. Prerequisites

- Do: `npm install`, then `cp .env.example .env` (no secrets needed for read-only verification).
- See: [`../scripts/verify.sh`](../scripts/verify.sh) targets `https://forno.celo.org` by default.

## 1. Agent identity

- Do: `npm run register -- --dry-run` (prints the plan; sends nothing), then `npm run register`.
- See: four ERC-8004 registrations, one per agent. Each tx carries the entry's ERC-8021 tag; the agent id opens at `https://8004scan.io/agents/celo/<id>`.

## 2. Per-request payment over x402

- Do: run the enrichment stage with inference: `npm run cohort -- --inference`.
- See: a USDC/USA₮ `Transfer` from the crew wallet to the endpoint's `payTo`, amount ≤ the per-payment cap (`X402_MAX_AMOUNT_PER_PAYMENT`). The settlement tx hash is written to the evidence ledger.

## 3. Agent Vault purchase + login

- Do: watch the checkout recording, or re-run the vaulted-card flow.
- See: the credit pack in the tool dashboard; the API key fetched through the vaulted login; no card and no password anywhere in this repo.

## 4. Altana session-key guardrails

- Do: `npm run cohort` and watch the session status line, or attempt a spend above the cap / to a non-allowlisted contract.
- See: the local policy refuses before anything is signed (`PolicyError`), and the session key refuses on-chain. Allowed spend settles within cap, before expiry.

## 5. Review-gated outreach

- Do: `npm run cohort`, then inspect `.state/review_queue.jsonl`.
- See: drafts with `status: pending_review`; nothing is sent. `Manager.approveDraft(id)` only marks a draft approved for a human — the crew has no send path.

## 6. The paid seller loop (client commissions a cohort)

- Do: `npm run seller`, then call `POST /cohort` with an x402 buyer.
- See: `402 Payment Required` → the buyer signs → the facilitator settles → the crew builds the cohort. `/health` reports the network, path and asset.
