# Data sourcing and lawful basis

This note answers the question a judge is most likely to ask about the crew: where
does the person-level contact data come from, and on what basis?

## What the crew does, and does not

- It **buys** person-level contact data per company from a **commercial data
  vendor** over the vendor's own paid, authenticated API. The default path buys
  from **Buy's hosted vendor routes** — Ploid (people search), ContactOut and Clay
  (person enrichment) — each of which is a paid HTTP 402 that the Agent Vault
  wallet settles.
- It **never scrapes** a site, and it **never** reads a page it is not entitled to
  read. There is no bulk scraping path anywhere in the code.
- It **never sends** outreach. Drafts land in a human review queue; a person sends.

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

1. **The login.** The crew signs in to the vendor's dashboard through Agent Vault,
   which substitutes the account's real credentials inside its own proxy — the crew
   holds no password and no TOTP. The vault returns a non-secret session handle, and
   the crew refuses to buy without it.
2. **The payment.** Each Buy route is a paid HTTP 402. Only the Agent Vault agent
   wallet can settle it; the crew holds no funds, card or key. An unpaid request
   returns the 402 and no data.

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
