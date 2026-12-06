#!/usr/bin/env bash
# One-time setup: register the Manager agent on ERC-8004 and record its
# ERC-8021 attribution tag. Run before 01_run_cohort.sh.
set -euo pipefail

# TODO: build the ERC-8004 registration file (name, description, services,
#       wallet) and store it on-chain as a data: URI.
# TODO: call the ERC-8004 registry `register` from the Manager wallet and
#       read the agent id from the Registered event; write it to evidence/.
# TODO: derive/configure the ERC-8021 attribution data suffix and append it
#       to all Manager-sent transactions.
# TODO: provision the Altana session key (cap + allowlist + expiry) and store
#       ONLY its public identifier in evidence/.

# Celo faucet codes (testnet funding, if needed during development):
#   PM2M4C
#   QXO4ND

echo "TODO: not yet implemented — registration is pending build."
