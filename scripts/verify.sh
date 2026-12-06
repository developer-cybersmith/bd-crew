#!/usr/bin/env bash
# Judge-facing verification: re-check every tx hash listed in
# evidence/README.md against Celo mainnet's public RPC (no API keys needed).
set -euo pipefail

RPC="${CELO_RPC_URL:-https://forno.celo.org}"

# TODO: parse tx hashes out of evidence/README.md, then for each hash:
#   cast receipt <hash> --rpc-url "$RPC"   # or: curl eth_getTransactionReceipt
# and confirm: status 0x1, expected from/to, and (for direct Manager txs)
# the ERC-8021 attribution suffix in the calldata.
# Note: x402 settlements are submitted by the Celo facilitator, so verify
# the payer via the token Transfer event, not the tx sender.

echo "TODO: not yet implemented — add hashes to evidence/README.md first."
echo "RPC target: $RPC"
