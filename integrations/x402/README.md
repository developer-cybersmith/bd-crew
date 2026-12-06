# x402 integration

What it does here: per-request HTTP payments on Celo mainnet. The Enrichment agent (and any other module that calls a paid API) pays in USDC over **x402**: request → `402 Payment Required` → signed stablecoin authorization → paid retry → settlement by the Celo facilitator. Executed via the `buy` CLI with a hard `--max-amount` cap; see [docs/reference/x402-buyer-loop.md](../../docs/reference/x402-buyer-loop.md) and [docs/reference/celo-mainnet-notes.md](../../docs/reference/celo-mainnet-notes.md).

Docs/facilitator: <https://x402.celo.org>

**Status:** implemented — buyer loop in `src/integrations/x402/buyer.ts` (quote → cap guard → pay → report settlement); seller endpoint in `src/integrations/x402/seller.ts` (`@x402/hono`, explicit price object, `X-API-Key` on verify/settle). The payer is `X402_PAYER_PRIVATE_KEY` when set, so spend can run under the Altana session key.
