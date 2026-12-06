#!/usr/bin/env bash
# The canonical end-to-end demo: one narrated run of the whole product.
# Implementation lives in scripts/02_demo.ts.
set -euo pipefail
exec npx tsx "$(dirname "$0")/02_demo.ts" "$@"
