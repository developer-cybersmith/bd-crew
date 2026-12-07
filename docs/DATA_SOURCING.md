# Data sourcing and lawful basis

This note answers the question a judge is most likely to ask about the crew: where
does the person-level contact data come from, and on what basis?

## What the crew does, and does not

- It **buys** person-level contact data per company from a **licensing data
  vendor** over the vendor's own paid, authenticated API. The default path buys
  from **Buy's hosted vendor routes** — **Ploid** (people search), and
  **ContactOut** or **Clay** (person enrichment) — each of which is a paid HTTP
  402 that the Agent Vault agent wallet settles. A second vendor route per step
  (**Apify**) runs only on a miss, and **Hunter.io** is the direct-key fallback.
- The **crew itself does not scrape.** It runs no crawler, holds no browser that
  reads a page, and parses no HTML. Every record comes from a vendor's paid API.
  Some of those vendors are data-automation platforms (for example **Apify**) that
  collect web data and sell access under their own terms. The crew is a
  **downstream buyer of a licensed service**, not the collector: it never fetches,
  parses or stores a LinkedIn page itself. Before a live run the operator confirms
  each vendor's terms permit automated API access (see *Vendor terms*).
- It **never sends** outreach. Drafts land in a human review queue; a person sends.

## The vendors, named

| Vendor | Step | What it returns | Why it is lawful to buy |
|---|---|---|---|
| **Ploid** (`ploid-linkedin-search`) | people search | People at a company, filtered by role | Ploid licenses professional-profile data and sells per-query search |
| **ContactOut** (`contactout-v1-linkedin-enrich-work-email`) | work-email enrich | A work email for a public professional profile | ContactOut publishes the work email it holds under its own terms |
| **Clay** (`clay-enrichment-person`) | person enrich | Profile fields and a work email | Clay enriches from licensed sources under its own terms |
| **Apify** (`apify-harvestapi-…`, `apify-dev-fusion-…`) | search/enrich fallback | Keyword search and batched profile enrichment | Apify is a commercial data-automation marketplace; each actor is a paid, licensed service |
| **Hunter.io** (Domain Search) | direct-key fallback | People and emails at a domain | Hunter licenses and publishes business email from its own crawl |

None of these is a scraped output owned by the crew. The crew calls a published,
paid endpoint and receives what the vendor chose to sell.

## Lawful basis

The vendor is the **controller** for the data it sells; the crew is a
**business-to-business recipient** of records the vendor already holds and is
entitled to license. The crew processes them for B2B sales contact, under the
lawful basis the vendor's own terms carry (typically legitimate interest for B2B
contact, with the vendor's own notice and opt-out honoured upstream).

### Legitimate-interests balancing test (Art. 6(1)(f))

- **Interest.** The crew helps a seller reach the right business contact about a
  product relevant to that company's function. This is ordinary B2B sales — a
  recognised legitimate interest.
- **Necessity.** Only the ICP's named roles, for only the domains that passed the
  rubric, and only the minimum fields to draft one touch. No bulk export, no
  special-category data, no consumer data.
- **Balance.** Contacts are business role-holders (support, operations,
  collections leadership), not consumers. The impact is low and expected in a
  business context; the vendor's upstream notice and opt-out apply.
- **Safeguards.** No automated sending (a human approves every message), an easy
  opt-out is honoured upstream, and data is retained only as long as the run.

The crew's own duties:

- **Minimisation.** It fetches only the roles the ICP names, for only the domains
  that passed the rubric — never a bulk export.
- **Purpose limitation.** Data is used to draft one first touch and nothing else.
- **No automated sending.** Every message is human-approved, so the crew never
  makes an automated marketing contact.
- **Retention.** Records live in the run's own `.state/` and evidence ledger; the
  operator deletes them per the vendor's licence.

## The vault's role

Two things gate the data, and the **Agent Vault** owns both:

1. **The login.** The crew signs in to the vendor's **regular website** through
   Agent Vault, which substitutes the account's real credentials inside its own
   proxy — the crew holds no password and no TOTP. The vault returns a non-secret
   session handle, and the crew refuses to buy without it. This sign-in on a
   regular website is what the entry submits for the Agent Vault track.
2. **The payment.** Each Buy route is a paid HTTP 402. The crew holds no funds,
   card or key, so it **cannot settle the 402 without the vault**: with no vault
   the data is never served, and an unpaid request returns the 402 and no data.
   (This says the crew cannot pay on its own; it is not a claim that no other
   party could.)

So the crew reaches only data it has paid for, on an account the operator licensed.
No code path can pull data the account did not buy.

## Vendor terms

Before a live run, confirm the terms in use permit **automated API access** and
**machine login**, both for the Buy gateway and for each underlying data vendor
(Ploid, ContactOut, Clay, or Hunter.io). The crew only calls the vendors' published
paid endpoints; it does not simulate a human browser session against a site that
forbids automation.

## If a vendor is unavailable

The finder degrades in a defined order, so judging never depends on one vendor:

1. **Buy's hosted paid routes, through the vault** — the real path. A paid search
   (`ploid-linkedin-search`), then a paid enrich per person
   (`contactout-v1-linkedin-enrich-work-email`, or the cheaper `clay-enrichment-person`).
   Each step holds a second vendor route, on by default: the **Apify keyword search**
   when the first search finds no people, and the **batched Apify profile enricher**
   (up to 10 profiles in one paid call) for the emails the first enrich missed. Set
   `BUY_PEOPLE_ENRICH=off` to skip the enrich step, or point
   `BUY_PEOPLE_SEARCH_ROUTE` / `BUY_PEOPLE_ENRICH_ROUTE` (and their `_FALLBACK_`
   twins) at other Buy routes.
2. **`HUNTER_API_KEY`** (or `DATA_VENDOR_API_KEY` with `DATA_VENDOR_PROVIDER`) —
   used only when `BUY_PEOPLE=off`. The default is **Hunter.io** Domain Search,
   which returns the people found at a domain with a role and often an email and a
   LinkedIn URL.
3. **`MockPeopleFinder`** — offline, deterministic, and **labelled as mock** in the
   transcript and on screen. It is never presented as live data.

Other live vendors that fit the same shape: **People Data Labs**, **Coresignal**,
**Captain Data**, and **NinjaPear** (Nubela's successor, company data only).

Proxycurl (Nubela) **shut down in July 2025** after LinkedIn's suit and a
permanent injunction, so it is not a live option. Point `BUY_PEOPLE_SEARCH_ROUTE` at
another Buy route to add a live fallback.
