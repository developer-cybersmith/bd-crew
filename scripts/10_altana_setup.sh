#!/usr/bin/env bash
# Altana owner setup: create the wallet, grant the Manager's session, approve x402.
# Implementation lives in scripts/10_altana_setup.ts.
#   ./scripts/10_altana_setup.sh --quote    # cost only, sends nothing
#   ./scripts/10_altana_setup.sh            # grant + approve + persist
#   ./scripts/10_altana_setup.sh --revoke   # one-transaction kill
set -euo pipefail
exec npx tsx "$(dirname "$0")/10_altana_setup.ts" "$@"
