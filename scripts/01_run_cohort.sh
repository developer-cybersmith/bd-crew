#!/usr/bin/env bash
# Run one prospecting cohort end to end.
# Implementation lives in scripts/01_run_cohort.ts.
set -euo pipefail
exec npx tsx "$(dirname "$0")/01_run_cohort.ts" "$@"
