# Buy integration

Buy (<https://usebuy.ai>, gateway <https://gateway.usebuy.ai>) is a marketplace
where an agent pays for a service per request with stablecoins on Celo. Every paid
route answers **HTTP 402**; the caller pays, then the route is served.

The crew uses Buy for two things:

- **Contact data** (`routes.ts`, paid by the Agent Vault agent wallet) — the
  employee-enrichment path.
- **Inference** (`client.ts`, paid over x402 from the Altana session).

## The employee-enrichment routes

Read live from `GET https://gateway.usebuy.ai/v1/catalog`:

| Capability | Route | Input → output | Price |
|---|---|---|---|
| `monid.linkedin.ploid.linkedin-search` | `/v1/social/linkedin/tools/ploid-linkedin-search` | company + title filters → people | $0.023 / $0.103 / $0.203 (1 / 5 / 10 results) |
| `monid.linkedin.contactout.v1-linkedin-enrich-work-email` | `/v1/social/linkedin/tools/contactout-v1-linkedin-enrich-work-email` | profile URL → profile + work email | $0.523 per call |
| `monid.linkedin.clay.enrichment-person` | `/v1/social/linkedin/tools/clay-enrichment-person` | profile URL or email → profile + work history | $0.067 per call |
| `monid.linkedin.apify.harvestapi-linkedin-profile-search-by-services` | `/v1/social/linkedin/tools/apify-harvestapi-linkedin-profile-search-by-services` | keyword → profiles | $0.023 / $0.103 / $0.203 (1 / 5 / 10 results) |
| `monid.linkedin.apify.dev-fusion-linkedin-profile-scraper` | `/v1/social/linkedin/tools/apify-dev-fusion-linkedin-profile-scraper` | up to 10 profile URLs → profiles + emails | $0.023 / $0.103 / $0.203 (1 / 5 / 10 results) |
| `monid.linkedin.ploid.linkedin-company` | `/v1/social/linkedin/tools/ploid-linkedin-company` | company name/URL/slug → company profile | $0.023 per call |
| `monid.linkedin.apify.harvestapi-linkedin-company-employees` | same host, `.../apify-harvestapi-linkedin-company-employees` | company → employees with title filters | **unavailable** at the time of writing |

### Two vendors per step

The crew runs the Ploid search, then one ContactOut enrich call per person. Each
step holds a **second** live route, so a single vendor being down does not lose the
run:

- **Search fallback** — the Apify keyword search. The crew puts the ICP roles and
  the company in the query, then prefers the rows whose company matches the target
  client-side.
- **Enrich fallback** — the Apify batched enricher. It takes up to 10 profile URLs
  in one paid call, so it fills the remaining emails far more cheaply than one call
  each. It runs only for the people the first enrich route could not fill.

`routes.ts` holds the route constants, the exact body builders (`linkedinSearchBody`,
`contactoutQuery`, `clayPersonBody`, `linkedinCompanyQuery`, `apifyProfileSearchBody`,
`apifyProfileEnricherBody`), the price tiers, and tolerant response parsers
(`parsePeopleSearch`, `parseEnrichedPerson`, `parseEnrichedPeople`). All are pure
and tested.

## The wire

1. `POST` the route with the schema body. The first call answers `402` with an
   `accepts` list (token, chain, `payTo`, `maxAmountRequired`).
2. Pay. On the vault path, `payRequest` signs and sends the `X-PAYMENT` header and
   returns the route's body. On the x402 path, `@x402/fetch` does the same with the
   Altana session key.
3. The route's `402` `resource`, `amount` and `payTo` come from the catalogue, so a
   caller can quote before paying. `maxAmount` refuses a route that costs more.

An unpaid request returns the 402 and no data — reproduce with:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  https://gateway.usebuy.ai/v1/social/linkedin/tools/ploid-linkedin-search
# 402
```

## Files

- `routes.ts` — route specs, body builders, price tiers, response parsers.
- `client.ts` — the inference route and the generic route resolvers.
- `src/agents/people_finder/vault_data.ts` — the paid two-step finder.
