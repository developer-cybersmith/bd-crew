# x402 buyer loop via the `buy` CLI

> **PRE-EXISTING REFERENCE — pattern only, not submission code.**
> Distilled from a working local pay-per-request script written before this
> hackathon window. Endpoint details generalized to a placeholder; the crew's
> implementation will be written fresh.

## Pattern

Four steps per paid call:

1. **Quote (free).** Call the endpoint with the `buy` CLI's `quote` command. It stops at the `402 Payment Required` challenge and prints the price — nothing is signed or spent.
2. **Guard the price.** Only proceed if the quoted price is within budget. Enforce this with the CLI's own hard cap: `--max-amount <USDC>` on the paying call — the CLI refuses to sign anything above it.
3. **Pay and call.** Re-issue the request via `buy --account <name> --verbose curl --max-amount <cap> -X POST -H 'Content-Type: application/json' --data '<body>' <endpoint>`. The CLI signs the stablecoin authorization, retries with payment, and returns the HTTP 200 response.
4. **Report the settlement.** The verbose stderr log contains the settlement transaction hash (grep for `"transaction"` or a `0x<64 hex>`). Record it as evidence.

## Skeleton (generalized)

```bash
BUY="${BUY_BIN:-$(npm prefix -g)/bin/buy}"
ENDPOINT="<buy marketplace service endpoint>"   # e.g. a paid inference API
MAX_AMOUNT="0.01"                                # hard per-call spend cap (USDC)
ACCOUNT="my"                                     # buy CLI account to pay from
BODY='{"model":"...","messages":[...]}'

"$BUY" --account "$ACCOUNT" quote  -X POST -H 'Content-Type: application/json' --data "$BODY" "$ENDPOINT" || true
OUT=$("$BUY" --account "$ACCOUNT" --verbose curl --max-amount "$MAX_AMOUNT" \
      -X POST -H 'Content-Type: application/json' --data "$BODY" "$ENDPOINT" 2>err.log)
grep -o '0x[a-fA-F0-9]\{64\}' err.log | head -1   # settlement tx hash
```

## Notes for the crew

- Always set `--max-amount`; treat it as the last line of defense even when the quote step passes.
- Keep stderr — it is where the settlement hash lands.
- Any paid endpoint behind x402 works with this loop, not just inference.
