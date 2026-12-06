#!/usr/bin/env bash
# Run one prospecting cohort end to end.
set -euo pipefail

# TODO: stage 1 — Manager loads ICP (voice-AI customer automation selling to
#       neobanks and credit-card processors) and seeds candidate companies.
# TODO: stage 2 — Enrichment scores each candidate; pays per-request over
#       x402 via the buy CLI with a hard --max-amount cap; logs tx hashes.
# TODO: stage 3 — People finder pulls contacts via Proxycurl using the API
#       key retrieved through the Agent Vault vaulted login.
# TODO: stage 4 — Messenger drafts first touches into the review queue ONLY
#       (never auto-send).
# TODO: stage 5 — append every tx hash + artifact link to evidence/README.md.

echo "TODO: not yet implemented — pipeline is pending build."
