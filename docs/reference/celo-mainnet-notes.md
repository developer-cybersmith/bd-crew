# Celo mainnet notes for agent payments

> **PRE-EXISTING REFERENCE — pattern only, not submission code.**
> Distilled from notes of a previous Celo hackathon entry (before this
> hackathon window). Facts and patterns only; no code is carried over.

## x402 on Celo mainnet

- The Celo facilitator lives at `https://api.x402.celo.org`; its signer address is listed by `https://api.x402.celo.org/supported` (observed: `0x0d74…FB48`).
- **The facilitator submits the settlement transactions.** Consequence: the buyer's ERC-8021 attribution tag does **not** attach to x402 settlement txs — the facilitator is the tx sender. Verify the payer via the stablecoin `Transfer` event instead. (Observed on both USDC and USA₮ settlements.)
- x402 **v1** has no extensions — no way to attach a builder-code/attribution extension. x402 **v2** sellers can declare an ERC-8021 builder-code extension, and a v2 buyer can attach it.
- A buyer should support both v1 and v2, let the caller choose among offered payment tokens, and cap each payment (a default of $0.50 per payment worked; refuse larger prices **before** signing anything).
- **Seller side:** settlement requires an `X402_API_KEY`, created by a human at <https://x402.celo.org>. Challenge (`402`) and `/verify` work without it; actual settlement does not.
- `payTo` on the seller can be the agent's own wallet (self-pay demo pattern).

## Stablecoins settleable via the facilitator (EIP-3009)

Constants below are inlined with citation from the previous entry's
`agentconnect/utils/celo_tokens.py` (values only, not code):

| Chain | Token | Address | Decimals | EIP-712 domain name | version |
|---|---|---|---|---|---|
| Celo mainnet (42220) | USDC | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` | 6 | `USDC` | `2` |
| Celo mainnet (42220) | USDT | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` | 6 | `Tether USD` | `1` |
| Celo mainnet (42220) | USA₮ | `0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771` | 6 | `Tether America USD` | `1` |
| Celo Sepolia (11142220) | USDC | `0x01C5C0122039549AD1493B8220cABEdD739BC44E` | 6 | `USDC` | `2` |

Sellers must advertise the matching EIP-712 domain name/version per token.

## ERC-8004 (agent identity)

- Registration flow: build the registration file → store it on-chain as a `data:` URI → call the registry's `register` from the agent wallet → read the agent id from the `Registered` event.
- Public explorer format: `https://8004scan.io/agents/celo/<agentId>` (e.g. a previous entry's agent #10067: <https://8004scan.io/agents/celo/10067>).
- Record the agent id in config after registration.

## ERC-8021 (attribution)

- Append the attribution suffix (builder code) to the calldata of every transaction the agent sends directly.
- Verify on-chain with `verifyTx` from `@celo/attribution-tags`.
- Confirmed working on: plain token transfers, ERC-8004 registration txs, DEX swaps. Confirmed **not** attached to: x402 settlements (facilitator-submitted, see above).

## Wallets and links

- Local-key wallets (e.g. an eth-account-backed wallet provider) work fine; keep key files mode `0600`, never committed.
- Fund the wallet with a little CELO for gas plus USDC/USA₮ for payments.
- Link formats: address `https://celoscan.io/address/<addr>`; tx `https://celoscan.io/tx/<hash>`.
- Public RPC: `https://forno.celo.org` (chain id 42220).
- Never expose a demo UI that spends from a real funded wallet.
