# Messenger agent

Drafts personalized first-touch outreach (email/LinkedIn) for the contacts the People finder surfaces, grounded in the Enrichment agent's signals. **Safety invariant:** drafts go into a human review queue only — this agent never auto-sends. Nothing leaves the system until a human approves it.

**Interface (planned):** `draft(contact, signals) -> draft_id` (queued); no send path exists in this module. Implementation TBD — this module is a scaffold.
