#!/usr/bin/env bash
# One-time setup: register the crew's four agents on ERC-8004, tagged.
# Implementation lives in scripts/00_register.ts. Run BEFORE any tx meant to count.
set -euo pipefail
exec npx tsx "$(dirname "$0")/00_register.ts" "$@"
