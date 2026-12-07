# Getting the keys — step by step

Everything the live path needs, in the order that keeps the golden rule safe:
**all registrations and the ERC-8021 tag come before any transaction.**
You can do steps 0–4 in any order, but run step 5 before step 6.

Nothing here is committed. Secrets go in `.env` only (git-ignored).

---

## Step 0 — Enroll in the event and read your attribution tag (2 min)

The tag is issued at enrollment and is the one thing that cannot be fixed later.
An untagged transaction is never credited.

```bash
loops enroll --event agents-open-for-business --displayName "Ravi Agrawal"
loops project get --event agents-open-for-business
```

Read `celo.attributionTag` from the output. For this entry it is:

```
celo_5f0b106befcc
```

Put it in `.env`:

```bash
CELO_ATTRIBUTION_TAG=celo_5f0b106befcc
```

Note: Loops issues the tag per builder account at enrollment. If you enroll
from your own account, use the tag `loops project get` prints for you.

Then tell the crew about your X handles:

- Follow `@Celo` and `@CeloDevs`.
- Post publicly later (step 7) with the demo clip and the repo link, tagging `@selfxyz` and `@Celo`.

---

## Step 1 — A funded agent key (5 min)

The agent sends its transactions from this key. Make a fresh one; never use a
personal wallet.

```bash
npm run keys:new
```

That prints three keys and their addresses. Copy `AGENT_PRIVATE_KEY` into `.env`.

Fund its address on **Celo mainnet**:

- A small amount of **CELO** for gas (ERC-8004 registration + tagged transfers).
- For the event faucet, use the codes from the brief: CELO `PM2M4C` (0.25/claim),
  USD₮ `QXO4ND` (0.10/claim). These close on 7 Dec, so claim early.
- Otherwise send a little CELO from any exchange.

```bash
AGENT_PRIVATE_KEY=0x...
```

Check it is funded before step 6:

```bash
node -e "import('viem').then(async ({createPublicClient,http,formatEther,defineChain})=>{const c=await createPublicClient({transport:http('https://forno.celo.org')});const a=process.env.AGENT_PRIVATE_KEY;const {privateKeyToAccount}=await import('viem/accounts');console.log(privateKeyToAccount(a).address, formatEther(await c.getBalance({address:privateKeyToAccount(a).address})))})"
```

---

## Step 2 — The two Altana keys (5 min)

Altana needs **no signup and no API key**. It is a relay that gives you a smart
account for a key you already hold. The wallet's address **is** the address of
your owner key, so funding is a plain transfer.

From the same `npm run keys:new` output, copy both:

```bash
ALTANA_ADMIN_KEY=0x...      # the wallet owner: creates, grants, revokes
ALTANA_SESSION_KEY=0x...    # the key the Manager spends with
```

Now create the wallet and see its address:

```bash
npm run altana:setup
```

- On the first run it creates the wallet and prints its address (`Wallet created`,
  plus `walletExplorer`). The grant step needs fees, so it may fail — that is expected.
- Send a little **CELO** (KeyStore registration fee + gas) and a little **USDC**
  (x402 spend) to that address.

Then grant the session for real:

```bash
npm run altana:setup
```

This authorizes the session within the on-chain cap, allowlist and expiry, makes
the two approvals a session needs to pay over x402, and writes
`.state/altana-session.json` (no key material in it). To see the cost first,
run `npm run altana:setup -- --quote`.

Optional knobs in `.env`:

```bash
ALTANA_SPEND_CAP_USD=25
ALTANA_TOKEN=USDC
ALTANA_EXPIRES_AT=          # ISO instant; default now + 48h
ALTANA_ALLOWLIST=           # extra contracts, comma-separated
```

---

## Step 3 — Agent Vault account, card and logins (15 min)

This is what lets the agent act on a real website without ever holding a card or
password.

1. Go to <https://app.agentvault.io> and create an account.
2. Add a **payment card** (agent wallet or card), with:
   - a low spend cap (for example $25),
   - a merchant allowlist that includes the data vendor's paid gateway (for
     example `usebuy.ai`), and
   - "approve every purchase" ON if you want a kill moment to show.
3. Add a **login** for the vendor's regular website (for example contactout.com),
   so the agent can sign in without the credentials. Point `DATA_VENDOR_SITE_URL` at
   that site and set `DATA_VENDOR_LOGIN_ID` to the login's label. This is the
   website the entry submits for the Agent Vault track. The paid data itself comes
   from Buy's routes (Step 3b); this login is the vaulted sign-in the crew requires
   before it buys. (Proxycurl shut down in July 2025 — use a current vendor.)
4. Open **"Set up your agent"** and copy the three variables it gives you:

```bash
SELF_AGENT_PAY_API_KEY=
SELF_AGENT_PAY_PROXY_URL=
SELF_AGENT_PAY_API_URL=
```

5. Install the SDK as that page instructs (it is not on npm):

```bash
npm i https://app.agentvault.io/sdk/agentvault-playwright.tgz
```

With `SELF_AGENT_PAY_API_KEY` set, the crew uses the live vault. Without it, the
offline mock runs.

### Step 3b — the paid Buy routes (default, 5 min)

The crew enriches employee data from Buy's real x402 routes
(<https://gateway.usebuy.ai>). It buys a people search, then a per-person enrich.
This path is on by default, and every call is paid by the Agent Vault agent wallet.
Each step also holds a second vendor route, tried only when the first finds no
people or fails, so one vendor outage does not lose the run.

```bash
BUY_PEOPLE=on
BUY_PEOPLE_SEARCH_ROUTE=            # default: Buy's ploid-linkedin-search route
BUY_PEOPLE_ENRICH_ROUTE=            # default: Buy's contactout work-email route
BUY_PEOPLE_ENRICH=on                # off skips the per-person enrich step
BUY_PEOPLE_MAX_RESULTS=5            # 1, 5 or 10 — the search tier and its price
BUY_PEOPLE_SEARCH_FALLBACK=on       # off disables the second search route
BUY_PEOPLE_ENRICH_FALLBACK=on       # off disables the second enrich route
AGENT_VAULT_DATA_TOKEN=USDC         # USDC, USDT or USAT
```

Fund the Agent Vault agent wallet: the wallet's owner sends it a small amount of
USDC on Celo mainnet. An agent cannot do this step; ask the owner. The crew holds no
funds, card or key.

To check a route and its price with no money, call it and read the 402:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  https://gateway.usebuy.ai/v1/social/linkedin/tools/ploid-linkedin-search
# 402
```

### Step 3c — the direct vendor key (optional fallback, 5 min)

Used only when `BUY_PEOPLE=off`. The default vendor is **Hunter.io**; it has a free
tier and a simple Domain Search API.

1. Create a key at <https://hunter.io/api-keys>.
2. Add it to `.env`:

```bash
DATA_VENDOR_PROVIDER=hunter
HUNTER_API_KEY=
```

With `BUY_PEOPLE=off` and a key set, `npm run cohort` calls Hunter directly. With
neither, the offline mock runs and is marked as mock in the transcript.

---

## Step 4 — x402 seller key and PayTo (5 min)

This is what makes the crew **open for business**: a client commissions a cohort
over x402.

1. Go to <https://x402.celo.org> and sign in with GitHub.
2. Create an **API key**. New accounts get 100 free mainnet settlement credits.
3. Pick a **PayTo address**: any wallet you control (the agent's or the payout
   wallet is fine). x402 payments carry no attribution tag yet, so this address
   is how the payments get counted — register it in the submission.

```bash
X402_API_KEY=
SELLER_PAY_TO=0x...
SELLER_PUBLIC_URL=          # public URL of /cohort once deployed
SELLER_PORT=8402
```

---

## Step 5 — Register the crew on ERC-8004 (2 min)

Only after the tag is set and the agent key is funded.

```bash
npm run register -- --dry-run   # prints the plan; sends nothing
npm run register                # four registrations, each tagged
```

This writes `.state/agents.<network>.json` (one file per network) with the agent
ids. Copy one id into the
submission field **ERC-8004 agent ID**.

---

## Step 6 — Run the live path (5 min)

```bash
npm run demo                    # the full flow, now on-chain
npm run seller                  # the paid endpoint clients call
npm run verify                  # re-check every hash from public RPC
```

To show the Altana kill switch:

```bash
npm run altana:setup -- --revoke
```

---

## Step 7 — Submission assets

- **Logo:** `assets/logo.png` (1024×1024).
- **Screenshots:** capture the run and the transcript (`.state/demo_transcript.md`).
- **Video:** record the run, the vaulted login, the payment, and the revocation.
- **Demo URL:** the deployed seller endpoint, or the transcript.
- **Public X post:** the demo clip + repo link, tagging `@selfxyz` and `@Celo`.
- Then create the Loops project: see [SUBMISSION.md](SUBMISSION.md). Flipping the
  repo public and creating the project is the point of no return — do it last.

---

## Where each value goes

| Variable | From |
|---|---|
| `CELO_ATTRIBUTION_TAG` | Step 0, `loops project get` |
| `AGENT_PRIVATE_KEY` | Step 1, `npm run keys:new` + funded |
| `ALTANA_ADMIN_KEY` | Step 2, `npm run keys:new` + funded |
| `ALTANA_SESSION_KEY` | Step 2, `npm run keys:new` |
| `SELF_AGENT_PAY_*` | Step 3, Agent Vault dashboard |
| `BUY_PEOPLE`, `BUY_PEOPLE_*`, `AGENT_VAULT_DATA_TOKEN` | Step 3b, Buy's routes (defaults work) |
| `X402_API_KEY`, `SELLER_PAY_TO` | Step 4, x402.celo.org |
| `HUNTER_API_KEY` (or `DATA_VENDOR_API_KEY`) | Step 3c, the fallback when `BUY_PEOPLE=off` |
| `DATA_VENDOR_SITE_URL`, `DATA_VENDOR_LOGIN_ID` | Step 3, the vault login handle for the vendor's regular website (default `https://contactout.com`) |
