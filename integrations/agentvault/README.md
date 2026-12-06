# Agent Vault integration

What it does here — two primitives, both load-bearing for the core job:

1. **Vaulted login** — the crew signs in to the data vendor's dashboard through
   Agent Vault. It fills mock tokens; the vault substitutes the real email,
   password and TOTP inside its own proxy, so no real credential enters this
   process. The login returns a **non-secret session handle**, and the crew refuses
   to buy without it.
2. **Agent-wallet payment** — the crew buys employee data from Buy's real x402
   routes with the vault's agent wallet (`av_wallet_<userId>`). The crew holds no
   funds, card or key.

Remove the vault and both primitives are gone: no session handle (the crew refuses
the buy) and no wallet (nothing can settle the 402). So the data is never served.
The vault's payment settles Buy's route on the vault's own rail; it is not a Celo
transaction the crew sends, so it carries no ERC-8021 tag (the tagged Celo rail is
the Altana session, in `../altana/`).

Docs: <https://docs.agentvault.io>

**Implementation:** `src/integrations/agentvault/client.ts` (`SdkAgentVault` for
the live SDK, `MockAgentVault` for offline rehearsals). The SDK is installed from
the dashboard's own URL, so it is loaded at runtime and only on the live path.
