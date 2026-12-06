# Demo video — shot list (3–4 minutes)

Record at 1080p. One clean take per shot; cut between shots. No employer branding.
The video must show the flow **and** the two kill moments the tracks reward.

## Before you record

- `cp .env.example .env` and fill every value in [SETUP.md](SETUP.md).
- Fund the agent wallet (CELO + a little USDC).
- `npm run register` (tagged) → `npm run altana:setup` → `npm run altana:setup -- --quote`.
- Have the Agent Vault dashboard open in a second window, on **Activity**.

## Shot 1 — the commission (20s)

- Say: "A client commissions a customer cohort. The crew is itself open for business."
- Run `npm run seller`, then in another terminal `curl -s -X POST localhost:8402/cohort -d '{}' -H 'content-type: application/json'`.
- Expected: a `402` with a price. Then pay it (the x402 client retries) and show the `200` and the cohort JSON.
- Show the settlement in the response header `x-payment-response`, and the `x402-settlement-received` row in `evidence/rows.jsonl`.

## Shot 2 — the crew plans and scores (25s)

- Run `npm run demo -- --limit 4`.
- Show: candidates scored, qualified list, and (if a `BUY_INFERENCE_ROUTE` is set) the paid inference line.

## Shot 3 — the Agent Vault (40s) ⭐ kill moment

- Show the vaulted login in the terminal: "vaulted login complete".
- Cut to the Agent Vault **Activity** feed: the login event, then the payment event.
- If the card rule is "approve every purchase": show the **Approval needed** event, approve it in the dashboard, and let the run continue. This is the kill moment.
- Say: "The crew filled mock tokens. It never held the card, the password or the TOTP."

## Shot 4 — the Altana session (40s) ⭐ kill moment

- Run `npm run altana:kill`.
- Show, in order: the cap refusing an over-cap spend, the allowlist refusing a foreign address, then "session revoked in one transaction".
- Open the revoke tx on CeloScan.
- Say: "The limit is enforced on-chain, not in a prompt. One transaction kills it."

## Shot 5 — the ERC-8021 tag (20s)

- Open any crew-sent transaction on CeloScan (the session grant or a transfer).
- Show **Input Data** ending in `802180218021802180218021802180` and the tag `celo_...`.
- Say: "Every transaction we send carries our tag. x402 settlements are counted through our registered PayTo address."

## Shot 6 — the deliverable (20s)

- Show `.state/demo_transcript.md` and `docs/assets/demo.html`.
- Say: "Contacts and outreach drafts land in a human review queue. The crew never sends."

## Post

- One team member posts the clip on X with the repo link, tagging `@selfxyz` and `@Celo`.
- Paste the post URL and the video URL into the Loops submission.
