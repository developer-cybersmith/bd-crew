#!/usr/bin/env bash
# The paid x402 seller endpoint: clients commission a cohort over x402.
# Implementation lives in scripts/serve_seller.ts.
set -euo pipefail
exec npx tsx "$(dirname "$0")/serve_seller.ts" "$@"
