# Data sourcing and lawful basis

This note answers the question a judge is most likely to ask about the crew: where
does the person-level contact data come from, and on what basis?

## What the crew does, and does not

- It **buys** person-level contact data per company domain from a **commercial
  data vendor** over the vendor's own paid, authenticated API.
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

The vendor's API is scoped to an authenticated account. The crew signs in through
**Agent Vault**, which substitutes the account's real credentials inside its own
proxy — the crew holds no password and no TOTP. The vault returns a non-secret
**session handle**, and the vendor's paid route scopes the answer to that account.
So the data the crew is entitled to is exactly the data the signed-in account may
see; there is no path to data the account could not already pull itself.

## Vendor terms

Before a live run, confirm the vendor's terms permit **automated, API access** and
**machine login** under the plan in use. The crew only calls the vendor's
published API endpoints; it does not simulate a human browser session against a
site that forbids automation.

## If the vendor is unavailable

The finder degrades in a defined order, so judging never depends on one vendor:

1. the paid Buy route (the real path, through the vault),
2. `HUNTER_API_KEY` (or `DATA_VENDOR_API_KEY` with `DATA_VENDOR_PROVIDER`) — a
   direct call to a live vendor. The default is **Hunter.io** Domain Search, which
   returns the people found at a domain with a role and often an email and a
   LinkedIn URL,
3. `MockPeopleFinder` — offline, deterministic, and **labelled as mock** in the
   transcript and on screen. It is never presented as live data.

Other live vendors that fit the same shape: **People Data Labs**, **Coresignal**,
**Captain Data**, and **NinjaPear** (Nubela's successor, company data only).

Proxycurl (Nubela) **shut down in July 2025** after LinkedIn's suit and a
permanent injunction, so it is not a live option. Point `AGENT_VAULT_DATA_ROUTE` at
a second vendor to add a live fallback.
