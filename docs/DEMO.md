# Demo runbook (judges)

Format: **do X → see Y**. Every on-chain "see" is independently verifiable via [../scripts/verify.sh](../scripts/verify.sh) or celoscan.io.

## 0. Prerequisites

- Do: clone this repo, `cp .env.example .env` (no secrets needed for read-only verification).
- See: [../scripts/verify.sh](../scripts/verify.sh) targets `https://forno.celo.org` by default.

## 1. Agent identity

- Do: open the 8004scan link in [../evidence/README.md](../evidence/README.md) row 1.
- See: TODO — the Manager agent's ERC-8004 registration (owner = Manager wallet).

## 2. Per-request payment over x402

- Do: TODO — command to replay or inspect the Enrichment agent's paid inference call.
- See: TODO — tx hash on celoscan; USDC transfer from the crew wallet; amount ≤ the per-payment cap.

## 3. Agent Vault purchase + login

- Do: TODO — watch the checkout recording / re-run the vaulted-card purchase flow.
- See: TODO — credit pack present in the tool dashboard; API key retrieved via vaulted login; no card or password ever in this repo.

## 4. Altana session-key guardrails

- Do: TODO — attempt a spend above the cap / to a non-allowlisted contract.
- See: TODO — rejection; allowed spend settles within cap, before expiry.

## 5. Review-gated outreach

- Do: TODO — run `scripts/01_run_cohort.sh` (or view recorded run).
- See: TODO — drafts land in the review queue; nothing is sent until human approval.
