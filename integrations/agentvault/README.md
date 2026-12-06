# Agent Vault integration

What it does here — two primitives, both load-bearing for the core job:

1. **Vaulted login** — the crew signs in to the data vendor's dashboard through
   Agent Vault. It fills mock tokens; the vault substitutes the real email,
   password and TOTP inside its own proxy, so no real credential enters this
   process. The login returns a **non-secret session handle**.
2. **Agent-wallet payment** — the crew buys the contacts from the vendor's paid
   Buy route with the vault's agent wallet (`av_wallet_<userId>`), scoped to that
   session handle. The crew holds no card.

Remove the vault and there is no session handle and no card, so the vendor refuses
the data. The vault's payment settles the vendor's route on the vault's own rail;
it is not a Celo transaction, so it carries no ERC-8021 tag (the tagged Celo rail
is the Altana session, in `../altana/`).

Docs: <https://docs.agentvault.io>

**Implementation:** `src/integrations/agentvault/client.ts` (`SdkAgentVault` for
the live SDK, `MockAgentVault` for offline rehearsals). The SDK is installed from
the dashboard's own URL, so it is loaded at runtime and only on the live path.
