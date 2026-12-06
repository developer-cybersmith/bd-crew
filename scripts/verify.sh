#!/usr/bin/env bash
# Judge-facing verification: re-check every tx hash in evidence/rows.jsonl against
# Celo's public RPC. Read-only; needs no API key.
# Implementation lives in scripts/verify.ts.
set -euo pipefail
exec npx tsx "$(dirname "$0")/verify.ts" "$@"
