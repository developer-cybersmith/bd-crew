# People-finder agent

Finds the right contacts at ICP-fit companies by **buying person-level contact
data** from a vendor's paid route.

The real path (`src/agents/people_finder/vault_data.ts`):

1. the crew signs in to the vendor's dashboard through an **Agent Vault vaulted
   login** (no credential enters this process) and gets a non-secret session handle;
2. it buys the contacts from the vendor's paid route with the **Agent Vault agent
   wallet**, scoped to that session handle.

The vendor scopes the contacts to the authenticated account, so the login is
load-bearing: no session handle means no data. The crew holds no card, key or
password.

**Fallbacks** (`src/agents/people_finder/finder.ts`): a direct call to a real vendor
— **Hunter.io Domain Search** by default (`HUNTER_API_KEY`, or `DATA_VENDOR_API_KEY`
with `DATA_VENDOR_PROVIDER`) — else `MockPeopleFinder` (offline, deterministic,
labelled as mock). Proxycurl (Nubela) shut down in July 2025 and is not a live
option.

**Implementation:** `vault_data.ts` (real path), `vendor.ts` (`HunterClient`, plus a
generic `VendorClient`), `finder.ts` (chooses one from the environment).
