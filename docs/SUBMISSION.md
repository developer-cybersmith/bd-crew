# Loops submission — ready-to-paste field values

Event: `agents-open-for-business` (loops.house). One project, two tracks.
Never rename the repo after registration. No employer branding anywhere.
Create with `loops project create`, then `loops project update` as assets land.

## Built-in fields

- **name:** `BD Crew`
- **tagline:** `An autonomous prospecting crew for hire — it pays its own way over x402 and holds no credentials.`
- **repoUrl:** `https://github.com/xragrawal/bd-crew`
- **description:**

  ```
  BD Crew is a multi-agent prospecting engine that is itself open for business.

  A client commissions a customer cohort over x402. The Manager accepts the job
  and operates from an Altana smart-account wallet under a session key the owner
  granted: an on-chain spend cap, a contract allowlist and an expiry, all
  enforced by the account contract and revocable in one transaction. Enrichment
  scores candidate companies against the ICP rubric, inside that cap. The crew
  needs person-level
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
- **videoUrl:** the uploaded `docs/assets/demo-mainnet.mp4` (mainnet take; the testnet cut `demo-testnet.mp4` is a second angle).
- **screenshots:** `.state/cohorts/` run records render at `GET /run?cohort=<id>`; capture the pipeline, contacts, drafts and spend ledger.
- **demoUrl:** run `npm run seller` + `npm run checkout` — the buyer page drives the whole loop live.

## Event extra fields

- **Agent wallet** (`--answer "Agent wallet=<addr>"`): `0xE4C3986c7CE8eEbAaF20FDd9fc42BAEF5686AE07` — the Altana smart account the agents send from. Never a private key.
- **Team contacts** (`--answer "Team contacts=..."`): `TODO` — name, email, Telegram, X for each member.
- **Region** (`--answer "Region=..."`): `TODO`
- **Payout wallet on Celo** (`--answer "Payout wallet on Celo=<addr>"`): `TODO`
- **ERC-8004 agent ID** (`--answer "ERC-8004 agent ID=<id>"`): manager **10329** (mainnet; also enrichment 10330, people_finder 10331, messenger 10332 — see `.state/agents.mainnet.json`).
- **Attribution tag** (`--answer "Attribution tag=celo_5f0b106befcc"`): `celo_5f0b106befcc`
- **x402 PayTo address** (`--answer "x402 PayTo address=<addr>"`): `0xE4C3986c7CE8eEbAaF20FDd9fc42BAEF5686AE07`
- **Named user** (`--answer "Named user=..."`): `TODO` — who uses it, the job it does, where volume came from.
- **buy transaction hashes** (`--answer "buy transaction hashes=..."`): x402 settlements the crew earned: `0x48b9f6d58f19eeb60d24c1910d51f86a7c67ce6f7f529d354d92a9b370b80228`, `0x38a0aa99d3d3ec4a1bc5d9c90a169893d51fac2fb218930f072d233cc503d167`, `0xfcb7df6b6ba774b5674a73c2c827d8fb74013d51a89264063871927f693efaf7` (Celo mainnet).
- **Altana Agent Wallets track details** (`--answer "Altana Agent Wallets track details=..."`):

  ```
  Wallet: 0xE4C3986c7CE8eEbAaF20FDd9fc42BAEF5686AE07 (Celo mainnet, non-custodial, owner = the operator)
  Session limits: $50/day USDC cap; call allowlist = USDC + Permit2; expiry 2026-12-09 07:56 UTC.
  Grant tx: 0x7f5bb90b75ec09206e71046fb911bf0c930fb60d7b2e0e382a8aca58f002ca36
  Approvals (tagged): 0x68e91981963a2b74da0260098b1fc08330cd91435a61dc1e8c1048465077f2c3, 0x7d536c46e4fa6e967b891cf11d21ccd66d77bf9862a22b352be2e520d5f032c1, 0x5bbf02e06b12c5ce9aaa55634f098883b2715d6d2231de92def2b394e8b7e644
  ERC-8004 identities (tagged): manager 10329, enrichment 10330, people_finder 10331, messenger 10332.
  Every spend/registration/approval tx carries the ERC-8021 tag celo_5f0b106befcc.
  The grant tx itself is relay-submitted setup the SDK cannot tag; no client money moves in it.
  x402 spend is evidenced payer-side (settlement tx + Transfer event) — x402 payments carry no tag by design.
  Revoke tx: 0xc6ac27b69b5ee2d10cfc8946bc063a535100c12363b539e12e6f5a3d6b4e70b8 (one transaction kills the session; `npm run altana:setup -- --revoke`).
  ```
- **Agent Vault: Online & Onchain Checkouts track details** (`--answer "Agent Vault: Online & Onchain Checkouts track details=..."`):

  ```
  Website used through Agent Vault: https://contactout.com (a regular website with a sign-in; this is the URL submitted for the track)
  Vaulted login: the contactout login is saved in the vault (label "contactout"); the crew fills
    mock tokens and the vault substitutes the real credentials — the crew never sees them.
    A sign-in recipe for contactout.com was contributed to the open registry (unverified,
    pending maintainer review); until it clears, the vaulted sign-in runs on the vault's mock
    driver and every page labels it honestly.
  Data routes: Buy x402 — ploid-linkedin-search (people), contactout work-email (enrich);
    second vendor per step: apify search + batched apify enricher (run only on a miss).
  Agent-wallet payments: the paid route calls are real when the live session exists; the
    per-vendor hashes land in the run log and evidence rows at run time.
  Spending rule set: the crew's own budget guard (per-job cap, clamped to the Altana
    session's remaining cap) gates every purchase before it is signed.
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
  --repoUrl "https://github.com/xragrawal/bd-crew" \
  --description "$(cat docs/SUBMISSION.description.txt)" \
  --answer "Attribution tag=celo_5f0b106befcc"

# Later, as assets land:
loops project update --event agents-open-for-business \
  --videoUrl "<url>" --screenshot <path> --demoUrl "<url>" \
  --answer "Agent wallet=<addr>" \
  --answer "ERC-8004 agent ID=<id>" \
  --answer "x402 PayTo address=<addr>"
```

Before creating: flip the repo PUBLIC (registration = the point of no return) and
keep the repo name `bd-crew` forever.
