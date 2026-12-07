# Celo "Agents Open for Business" — Submission Brief (BD Crew)

Date: 6 Dec 2026 · Owners: Ravi Agrawal + Jayesh
Event: loops.house/agents-open-for-business · Submissions close **Mon 7 Dec 2026 09:00 GMT (14:30 IST)**
Tracks: **Agent Vault (Self)** + **Altana Smart Agentic Wallets** (one project, both tracks; win cap 2)
Repo: github.com/xragrawal/outreach-engine (PRIVATE until registration; flip to public AT registration, never rename after)
Supersedes v1 scope (withdrawn). RULE: no employer branding anywhere in this entry — repo, video, or submission text.

---

## 1. Use case (v2, locked)

**BD Crew** — an autonomous prospecting crew for hire. Companies commission it to build a verified customer cohort: it researches the open web, buys its own data tooling with a card it never sees, pays for inference and data per-request from an onchain-capped wallet, and delivers review-ready outreach drafts. **It is itself open for business: clients pay per job over x402.**

**One-liner for judges:** A multi-agent prospecting crew that earns stablecoins per job over x402, spends them on data and inference inside an onchain-enforced budget (Altana session key), and checks out on regular websites with credentials it never holds (Agent Vault) — demonstrated on a real cohort build for a named operator.

**Demo scenario:** Ravi (named user, the crew's operator) runs the crew's first engagement:
> "ICP: voice-AI customer automation. Target buyers: US neobanks and credit-card processors resembling Solid. Budget $25. Deliver a qualified cohort with first-touch drafts."

**The 6-step run (what the video shows):**
1. **Client pays the crew over x402** (seller endpoint, USA₮/USDC on Celo mainnet) to commission the cohort build. MANAGER accepts the job + budget.
2. **MANAGER** operates from an **Altana smart wallet** under a session key Ravi granted: $25 cap, allowlist = x402 facilitator + stablecoin contracts, 48h expiry, one-tx revocation.
3. **ENRICHMENT** scores neobank/card-processor candidates against the ICP-fit gate (signals: digital-first card product, high support-call exposure, hiring support/collections roles, funding stage) — paying per-request over **x402** for inference/data via the buy marketplace, inside the cap.
4. The crew needs person-level contact data → **MANAGER signs in to the data vendor's regular website through an Agent Vault vaulted login** (mock tokens in; real email/password/TOTP substituted inside the vault). This is the website the entry submits for the Agent Vault track. The login returns a non-secret session handle, and the crew refuses to buy without it.
5. **PEOPLE FINDER** **buys employee data from Buy's real x402 routes with the Agent Vault agent wallet** (capped, merchant-allowlisted, kill-switchable; the crew holds no funds, card, key or password): a paid people search, then a paid enrich per person. No wallet → the 402 is never settled → no data.
6. **MESSENGER** drafts personalized first touches into a review queue (nothing auto-sends). Ravi approves; one real outreach goes out (channel TBD — §11). Run closes with receipts: tagged mainnet txs, x402 settlements, checkout receipt, and the two kill moments — Vault kill switch + Altana revocation — on camera.

**Problem framing (for README/video):** Agents that work for businesses must (a) read untrusted web content — every prospect page is a prompt-injection vector — so they must hold zero real credentials (Agent Vault); and (b) spend money unsupervised — so the limit must be enforced onchain, not in a prompt (Altana).

**Explicitly OUT of scope:** 8→4 agents (ICP creation is manual input; filtering folds into Enrichment); one seed/ICP/cohort; LinkedIn read-only (ToS + account-safety); autonomous sending; follow-ups; WhatsApp; any employer branding/pipeline/CRM reuse.

---

## 2. Track mapping + judging weights

**Agent Vault track** (integration 30% · innovation 30% · named user + real job 25% · real use 15%):
- Integration depth = two Vault primitives chained (vaulted login to a regular website → agent-wallet payment of Buy's real x402 data routes) + x402 onchain payment alongside (track requirement). Load-bearing for payment: the crew holds no funds, card or key, so it cannot settle a 402 without the vault. On top of that, a crew policy buys nothing until the login returns a live session handle.
- Innovation = the purchase fills the engine's own documented gap (contact data), not a toy checkout.
- Named user = Ravi, real job = a real cohort delivered.

**Altana track** (execution · value prop · tagged traction · named user+real job — 25% each):
- Canonical demo: agents paying their own x402 way inside a session-key cap, with live one-tx revocation.
- Tagged traction = all non-x402 spend txs carry the ERC-8021 tag; x402 spend evidenced via payer side (see §8 gotcha).

---

## 3. Eligibility checklist (trimmed scope, owners + target hour)

**ORDERING IS IRREVERSIBLE: all registrations + the attribution tag BEFORE the first transaction meant to count.**

Shared (every entry):
- [ ] (H1, Ravi) Agent Vault account: 1 card (cap $25, allowlist the data gateway `usebuy.ai`) + 1 login (the vendor's regular website, e.g. contactout.com — this is the URL submitted for the track)
- [ ] (H1, Ravi) Altana wallet created; faucet CELO (code `PM2M4C`) + USD₮ (code `QXO4ND`, 3rd char is letter O)
- [ ] (H1, Ravi) X402 seller API key at x402.celo.org (GitHub sign-in; 100 free mainnet settlement credits) — REQUIRED for the paid-job endpoint
- [ ] (H1, Jayesh) ERC-8004 registration × 4 agents; ERC-8021 tag wired into tx-building code
- [ ] (H1, Ravi) Loops registration; repo flipped PUBLIC; PayTo address registered
- [ ] (H1, Ravi) Self Agent ID (recommended; quick win)
- [ ] (H1, Ravi) Follow @Celo + @CeloDevs on X
- [ ] Celo mainnet only for all counted activity

Agent Vault track:
- [ ] Agent completes the Proxycurl checkout with the vaulted card (recorded)
- [ ] Agent session via vaulted login to retrieve API key (recorded)
- [ ] x402 onchain payment present alongside the web checkout
- [ ] Kill-switch moment in the video

Altana track:
- [ ] Session key to MANAGER: spend cap + contract allowlist (x402 facilitator, USDC/USD₮) + expiry
- [ ] Agents pay their own x402 way inside the cap
- [ ] One-tx revocation demonstrated (video)
- [ ] All non-x402 spend txs carry the attribution tag

x402 / real use (counts in both tracks):
- [ ] Paid inference/data calls via buy CLI on Celo mainnet (pattern proven, see repo `docs/reference/x402-buyer-loop.md`)
- [ ] Crew's paid cohort endpoint settles a real x402 payment (seller side)

---

## 4. NEAR lessons applied (from the Nov 14 post-mortem)

1. **Ship one funded real-money loop** — the single highest-leverage item (we lost NEAR on "Real Not Simulated"). Here: client pays crew (x402) → crew pays services (x402) → crew buys tooling (card) → cohort delivered.
2. **Judge-runnable "do X, see Y"** — `scripts/verify.sh` re-verifies every claimed tx from public RPC; `docs/DEMO.md` is a 2-minute runbook. (Emporium's 80/80 re-verifiable payments won NEAR.)
3. **README leads with the live-evidence table** (tx hashes, celoscan/8004scan links) before any prose — DevRel shortlists from onchain data.
4. **Real receipt over design** — the Proxycurl purchase receipt + x402 settlements, not architecture diagrams.
5. **Honest labeling wins with AI judges** — `docs/FRESHNESS.md` declares new code vs pre-existing patterns; evidence labeled proven/unproven.
6. **Foreground the differentiator before caveats** — concept ("agents that hold no credentials and can't overspend") first, limitations last.

---

## 5. Assets: existing vs remaining (with % completion)

| Component | Status | % | What remains |
|---|---|---|---|
| x402 payment loop (buy CLI v0.8.8 installed, Node 22) | WORKING | 90% | Point payer at Altana session-key wallet |
| x402 SELLER endpoint (paid cohort job) | PATTERN | 40% | Fresh FastAPI route + X402_API_KEY + settle (pattern in repo reference notes) |
| ERC-8004 registration | PATTERN (mainnet-verified) | 70% | Fresh script; register 4 agents |
| ERC-8021 attribution tag | PATTERN (mainnet-verified) | 70% | Fresh wiring in new repo |
| Celo token/facilitator constants | DONE | 100% | In repo `docs/reference/celo-mainnet-notes.md` |
| ICP-fit scoring rubric | REWRITE | 20% | Old rubric targeted inference buyers; rewrite for neobank/card-processor ICP signals |
| Cohort state store | SIMPLE | 60% | JSON/SQLite in repo (skip heavy CRM) |
| People finder (Proxycurl client) | NONE | 10% | Thin REST client; key via vaulted login |
| Messenger (draft composer) | THIN | 10% | Template + personalization via x402 inference |
| MANAGER orchestrator | NONE | 0% | Run loop, budget check, dispatch |
| Agent Vault integration | NONE | 0% | Account + card + 2 logins + MCP wiring |
| Altana session key | NONE | 0% | Wallet, cap/allowlist/expiry, revocation demo |
| Proxycurl purchase | NONE | 0% | Happens in-run, by the agent |
| README/video/submission | SCAFFOLDED | 20% | Repo scaffold live; evidence/video/README to fill |

**Overall ≈ 30%.** Done = the riskiest plumbing (payments, registration, tagging — mainnet-proven patterns). Remaining ≈ 10–14 build-hours across two people.

---

## 6. Repo + packaging

Scaffold live on `main` (commit 179a7345): `agents/{manager,enrichment,people_finder,messenger}/`, `integrations/{agentvault,altana,x402,erc8004}/`, `scripts/{00_register,01_run_cohort,verify}.sh`, `evidence/`, `docs/{DEMO,FRESHNESS}.md`, `docs/reference/` (neutralized pattern notes), `.env.example`, `.gitignore`.

Packaging rules:
- Public AT Loops registration; do not rename/transfer afterward (must resolve at judging, 11 Dec).
- Commit as you build — within-window history is freshness evidence.
- No secrets ever; `.env.example` placeholders only; Vault mock tokens only in logs.
- Neutrality: no employer branding anywhere in repo, video, or submission text.

---

## 7. Hour-by-hour (deadline 14:30 IST)

- **H1 (both, accounts/registrations ONLY — nothing onchain before done):** Agent Vault account/card/logins · Altana wallet + faucets · X402_API_KEY at x402.celo.org · ERC-8004 ×4 + tag wiring · Loops registration + repo public + PayTo registered · Self Agent ID · X follows.
- **H2–H4 (Jayesh):** MANAGER + ENRICHMENT — Altana session key client, x402 buyer loop (port pattern), x402 SELLER cohort endpoint, scoring code, tagged txs.
- **H2–H4 (Ravi, parallel):** ICP candidate list (neobanks/card processors resembling Solid), exclusion check, and the recorded Proxycurl purchase BY THE AGENT once Vault card is live.
- **H5–H6:** PEOPLE FINDER via vaulted login · MESSENGER drafts · full recorded run: client x402 payment → cohort → receipts → checkout → drafts → approval → one outreach out.
- **H7:** README evidence table, video (incl. kill switch + revocation), submit before 14:30 IST.

**Fallback ladder (cut in this order if late):** 1) Gmail vaulted login (use Proxycurl login only) → 2) live outreach send (deliver drafts + cohort report to operator instead; see §11) → 3) Self Agent ID. NEVER cut: registrations, the vaulted checkout, x402-inside-cap, the recorded run, README evidence table.

---

## 8. Technical gotchas (verified on mainnet, previous entry)

- **x402 txs carry no attribution tag** — the facilitator submits settlement txs. Register the seller PayTo address; evidence x402 spend from the payer side (Transfer events + x-payment-response headers).
- **Seller settlement needs `X402_API_KEY`** from x402.celo.org (new accounts: 100 free mainnet settlement credits). Without it, `/verify` works but `/settle` fails.
- x402 v1 has no extensions; v2 supports the ERC-8021 builder-code extension — declare our tag as app code for v2 sellers.
- Faucet codes: CELO `PM2M4C` (0.25/claim), USD₮ `QXO4ND` (0.10/claim), open until 7 Dec.
- Token addresses + EIP-712 domains: repo `docs/reference/celo-mainnet-notes.md`.
- buy CLI: `npm i -g @celo/buy`, Node 22+; paid buy calls count as real use in every track.

---

## 9. Risks & boundaries

- **Freshness rule:** code written from 20 Nov. Repo = new integration code; pre-existing assets are declared in `docs/FRESHNESS.md` as pattern references only.
- **Other outreach automation (teammate-owned):** read-only evidence, separate state — do not touch, cite, or merge.
- **LinkedIn:** read-only research only; accounts already warm from other automation. Sends via the channel chosen in §11.
- Sponsored gas ≠ builder contribution (describe relayer architecture if used); counted users must be wallets outside the team; self-trading/arbitrage scores zero — the crew's x402 self-payment is a business-loop demo, NOT traction; don't claim it as traction.
- Repo must stay public and resolve through judging (11 Dec).

---

## 10. Phase 2 (only after Phase 1 is submission-ready)

1. Self Agent ID on agents + the cohort API serving ONLY verified agents (external-user counting; opens Self track option)
2. Cost-per-qualified-contact computed from onchain receipts (the KPI that matters)
3. Separate kill-moment clips (Vault kill switch, Altana revocation mid-run)
4. Telegram run-report to operator (Hermes-native)
5. WhatsApp messenger route (likely post-hackathon)

---

## 11. Open decisions

1. **Outreach send channel** (internal discussion pending — the send is NOT a scored requirement; scored items are the Vault checkout+login, x402, and the Altana cap). Options:
   a. **Drafts-only delivery** — cohort + drafts delivered to operator (Telegram/email); human sends by hand. Simplest, zero extra integration; weakest on "real use" flavor.
   b. **Telegram DM to prospect** — Hermes-native, no extra auth; plausible for fintech/crypto-flavored prospects; check prospect presence first.
   c. **WhatsApp message** — the engine plan's channel #2; needs a sender path.
   d. **Email via vaulted Gmail login** — original plan; adds a third Vault primitive but the most setup.
   Default if undecided by H5: (a) + operator sends one manually on camera.
2. ~~Final crew name~~ DECIDED: **BD Crew**.
3. Any real third-party voice-AI company whose cohort this could genuinely be (stronger named-user story than operator-runs-own-crew)?
4. Who records/edits the video, and when (H6 block)?
