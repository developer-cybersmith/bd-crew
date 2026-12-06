# People-finder agent

Enriches employee data: finds the right people at ICP-fit companies by **buying
their contact data** from a vendor's paid API. Nothing is scraped.

## The real path — Buy's x402 routes, paid by the Agent Vault wallet

The default path (`src/agents/people_finder/vault_data.ts`,
`src/integrations/buy/routes.ts`) runs two paid steps per company. Each call is an
HTTP 402; the Agent Vault agent wallet settles it, and the crew holds no funds,
card or key.

1. **Search** — `monid.linkedin.ploid.linkedin-search` finds the people at the
   company, filtered to the ICP roles. Send `currentCompany` and `title`;
   `maxResults` is 1, 5 or 10 ($0.023 / $0.103 / $0.203).
2. **Enrich** — one paid call per person to add the work email:
   `monid.linkedin.contactout.v1-linkedin-enrich-work-email` (profile + work email,
   $0.523) or the cheaper `monid.linkedin.clay.enrichment-person` (profile and work
   history, $0.067).

Before either call the crew signs in to the vendor's dashboard through an **Agent
Vault vaulted login** (no credential enters this process) and gets a non-secret
session handle. The crew refuses to buy without it. The vault wallet is the only
payer, so remove the vault and the 402 is never settled: no vault, no data.

### A second vendor per step

Each step holds a second live route, so one vendor being down does not lose the
run. The fallback search is the Apify keyword search (the crew adds the company to
the query and prefers the matching rows). The fallback enrich is the Apify batched
profile enricher, which takes up to 10 profile URLs in one paid call and fills the
emails the first enrich route missed, far more cheaply than one call each. Both are
on by default; see the env table below.

`monid.linkedin.apify.harvestapi-linkedin-company-employees` would do the whole job
in one call (company → employees with title filters) but Buy lists it as
unavailable, so the crew does not depend on it.

## The fallback — a direct vendor key

Set `BUY_PEOPLE=off` to skip the Buy path. Then a direct call to a live vendor is
used when `HUNTER_API_KEY` (or `DATA_VENDOR_API_KEY` with `DATA_VENDOR_PROVIDER`) is
set: **Hunter.io** Domain Search by default. Proxycurl (Nubela) shut down in July
2025 and is not a live option.

## Env

| Variable | Meaning |
|---|---|
| `BUY_PEOPLE` | `on` (default) uses the Buy path; `off` uses the vendor key |
| `BUY_PEOPLE_SEARCH_ROUTE` | the paid search route (default: Buy's ploid search) |
| `BUY_PEOPLE_ENRICH_ROUTE` | the paid enrich route (default: Buy's ContactOut work email) |
| `BUY_PEOPLE_ENRICH` | `off` skips enrichment |
| `BUY_PEOPLE_MAX_RESULTS` | `1`, `5` or `10` — the search tier and its price |
| `AGENT_VAULT_DATA_TOKEN` | the token the vault pays in (`USDC`, `USDT` or `USAT`) |
| `HUNTER_API_KEY` / `DATA_VENDOR_API_KEY` | the fallback vendor key |

**Implementation:** `vault_data.ts` (the paid two-step), `vendor.ts` (`HunterClient`
and a generic `VendorClient`), `finder.ts` (chooses one from the environment).
