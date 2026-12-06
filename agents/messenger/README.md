# Messenger agent

Drafts personalized first-touch outreach (email/LinkedIn) for the contacts the People finder surfaces, grounded in the Enrichment agent's signals. **Safety invariant:** drafts go into a human review queue only — this agent never auto-sends. Nothing leaves the system until a human approves it.

**Implementation:** `src/agents/messenger/draft.ts` (`composeDraft`, `queueDraft`). There is no send function in the module — the review queue is the end of the line.
