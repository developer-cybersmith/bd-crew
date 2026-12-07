# Demo runbook (judges)

Format: **do X → see Y**. Every on-chain "see" is independently verifiable via [../scripts/verify.sh](../scripts/verify.sh) or celoscan.io.

## 0. Prerequisites

- Do: `npm install`, then `cp .env.example .env` (no secrets needed for read-only verification).
- See: [`../scripts/verify.sh`](../scripts/verify.sh) targets `https://forno.celo.org` by default.
- Fastest look: `npm run demo` runs the whole flow with no secrets and writes `.state/demo_transcript.md`.

## 1. Agent identity

- Do: `npm run register -- --dry-run` (prints the plan; sends nothing), then `npm run register`.
- See: four ERC-8004 registrations, one per agent. Each tx carries the entry's ERC-8021 tag; the agent id opens at `https://8004scan.io/agents/celo/<id>`.

## 2. Per-request payment over x402

- Do: run a paid Buy data route through the vault wallet: `npm run demo -- --limit 4`.
- See: a USDC/USA₮ `Transfer` from the crew wallet to the endpoint's `payTo`, amount ≤ the per-payment cap (`X402_MAX_AMOUNT_PER_PAYMENT`). When a live Altana session is present the payment is signed by the session key and gated on-chain; otherwise the plain `X402_PAYER_PRIVATE_KEY` payer runs. The settlement tx hash is written to the evidence ledger.

## 3. Agent Vault login + agent-wallet payment

- Do: `npm run cohort` with `SELF_AGENT_PAY_API_KEY` set (the vault SDK is installed per your dashboard's "Set up your agent" step).
- See: the vault's proxy browser signs in to the vendor's regular website (default `contactout.com`) — the crew fills mock tokens (`av_login_…`), the vault substitutes the real email/password/TOTP, so no credential enters this process. Then the crew buys employee data from Buy's real x402 routes: a paid people search (`ploid-linkedin-search`), then a paid enrich per person (`contactout-v1-linkedin-enrich-work-email`). Each call is a 402 the vault agent wallet (`av_wallet_<id>`) settles, subject to the account's spending rules. With no API key the offline mock runs, answers the same route shapes, and no browser opens.

## 4. Altana session-key guardrails

- Do: `npm run altana:setup -- --quote` (cost, sends nothing), then `npm run altana:setup` (grant the session), then `npm run cohort`.
- See: `grantSession` authorizes a separate session key within an **on-chain** cap + call allowlist + expiry; every spend the crew makes runs under it. Attempt a spend above the cap or to a non-allowlisted contract: the local pre-check refuses before anything is signed (`PolicyError`), and the account contract refuses on-chain. `npm run altana:setup -- --revoke` kills the session in one transaction.

## 5. Review-gated outreach

- Do: `npm run demo`, then inspect `.state/demo_review_queue.jsonl` (and `.state/demo_transcript.md`).
- See: drafts with `status: pending_review`; nothing is sent. The demo also approves one draft and rejects one to show the gate: `Manager.approveDraft(id)` only marks a draft approved for a human — the crew has no send path at all.

## 6. The paid seller loop (client commissions a cohort)

- Do: `npm run seller`, then call `POST /cohort` with an x402 buyer.
- See: `402 Payment Required` → the buyer signs → the facilitator settles → the crew builds the cohort. `/health` reports the network, path and asset.
