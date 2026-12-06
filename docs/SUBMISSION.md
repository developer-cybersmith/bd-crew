# Loops submission — ready-to-paste field values

Event: `agents-open-for-business` (loops.house). One project, two tracks.
Never rename the repo after registration. No employer branding anywhere.
Create with `loops project create`, then `loops project update` as assets land.

## Built-in fields

- **name:** `BD Crew`
- **tagline:** `An autonomous prospecting crew for hire — it pays its own way over x402 and holds no credentials.`
- **repoUrl:** `https://github.com/xragrawal/outreach-engine`
- **description:**

  ```
  BD Crew is a multi-agent prospecting engine that is itself open for business.

  A client commissions a customer cohort over x402. The Manager accepts the job
  and operates from an Altana smart-account wallet under a session key the owner
  granted: an on-chain spend cap, a contract allowlist and an expiry, all
  enforced by the account contract and revocable in one transaction. Enrichment
  scores candidate companies against the ICP rubric and pays per request over
  x402 for inference and data, inside that cap. The crew needs person-level
  contact data, so it signs in to the data vendor through an Agent Vault vaulted
  login — the crew fills mock tokens and the vault substitutes the real email,
  password and TOTP, so no real credential ever enters the process — then buys the
  data from Buy's real x402 routes with the Agent Vault agent wallet. The People
  finder runs a paid people search, then a paid enrich per person; the Messenger
  writes first-touch drafts into a human review queue and never sends.

  Why it matters: an agent that reads untrusted web pages must hold zero real
  credentials (Agent Vault), and an agent that spends money unsupervised must
  have its limit enforced on-chain, not in a prompt (Altana). Both are shown on a
  real cohort build for a named operator, with every counted transaction tagged
  ERC-8021.
  ```
- **videoUrl:** `TODO`
- **screenshots:** `TODO` — at least one; a clean `npm run demo` transcript capture works.
- **demoUrl:** `TODO` — the seller endpoint, or the demo transcript.

## Event extra fields

- **Agent wallet** (`--answer "Agent wallet=<addr>"`): `TODO` — the address the agent sends from. Never a private key.
- **Team contacts** (`--answer "Team contacts=..."`): `TODO` — name, email, Telegram, X for each member.
- **Region** (`--answer "Region=..."`): `TODO`
- **Payout wallet on Celo** (`--answer "Payout wallet on Celo=<addr>"`): `TODO`
- **ERC-8004 agent ID** (`--answer "ERC-8004 agent ID=<id>"`): `TODO` — from `.state/agents.json` after `npm run register`.
- **Attribution tag** (`--answer "Attribution tag=celo_d81fe0631c2d"`): `celo_d81fe0631c2d`
- **x402 PayTo address** (`--answer "x402 PayTo address=<addr>"`): `TODO` — the seller's `SELLER_PAY_TO`.
- **Named user** (`--answer "Named user=..."`): `TODO` — who uses it, the job it does, where volume came from.
- **buy transaction hashes** (`--answer "buy transaction hashes=..."`): `TODO` — x402 buy hashes, comma-separated.
- **Altana Agent Wallets track details** (`--answer "Altana Agent Wallets track details=..."`):

  ```
  Wallet: <Altana wallet address>
  Session limits: $25/day USDC cap; call allowlist = USDC + Permit2; expiry now+48h.
  Grant tx: <hash>    Revoke tx: <hash>
  Every non-x402 spend carries the ERC-8021 tag celo_d81fe0631c2d (the SDK appends
  it via appCode). x402 spend is evidenced payer-side (settlement tx + Transfer event).
  ```
- **Agent Vault: Online & Onchain Checkouts track details** (`--answer "Agent Vault: Online & Onchain Checkouts track details=..."`):

  ```
  Website used through Agent Vault: https://contactout.com (a regular website with a sign-in; this is the URL submitted for the track)
  Vaulted login: credentials substituted inside the vault; the crew holds only mock tokens.
  Data routes: Buy x402 — ploid-linkedin-search (people), contactout work-email (enrich);
    second vendor per step: apify search + batched apify enricher (run only on a miss).
  Agent-wallet payments (each labelled with its vendor in the run log and evidence row):
    <hash> (search via ploid), <hash> (enrich via contactout)
  Spending rule set: <card cap / merchant allowlist / approve-every-purchase>
  ```
- **Public X post** (`--answer "Public X post=<url>"`): `TODO` — required for the Agent Vault + Self tracks; tag `@selfxyz` and `@Celo`.
- **Founder and/or Project Handles on X** (`--answer "...=..."`): `TODO`
- **Follow @Celo and @CeloDevs on X** (`--answer "...=yes"`): `yes`

## Create / update commands

```bash
# Minimum viable create (name + repo), then fill the rest with update:
loops project create --event agents-open-for-business \
  --name "BD Crew" \
  --tagline "An autonomous prospecting crew for hire — it pays its own way over x402 and holds no credentials." \
  --repoUrl "https://github.com/xragrawal/outreach-engine" \
  --description "$(cat docs/SUBMISSION.description.txt)" \
  --answer "Attribution tag=celo_d81fe0631c2d"

# Later, as assets land:
loops project update --event agents-open-for-business \
  --videoUrl "<url>" --screenshot <path> --demoUrl "<url>" \
  --answer "Agent wallet=<addr>" \
  --answer "ERC-8004 agent ID=<id>" \
  --answer "x402 PayTo address=<addr>"
```

Before creating: flip the repo PUBLIC (registration = the point of no return) and
keep the name `outreach-engine` forever.
