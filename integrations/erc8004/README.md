# ERC-8004 / ERC-8021 integration

What it does here:

- **ERC-8004** — on-chain agent identity. The Manager agent registers in the ERC-8004 registry with its registration file, giving the crew a verifiable, portable identity (visible on 8004scan).
- **ERC-8021** — attribution. The Manager appends its builder/attribution tag as a data suffix to the transactions it sends, so the crew's activity is attributable on-chain. Note: x402 settlement transactions are submitted by the facilitator, so the tag does not attach to those — see [docs/reference/celo-mainnet-notes.md](../../docs/reference/celo-mainnet-notes.md).

Docs: <https://docs.celo.org/build-on-celo/build-with-ai/8004>

**Status:** implemented — `src/integrations/erc8004.ts` (registration file → tagged `register` → agent id), run by `scripts/00_register.ts`.
