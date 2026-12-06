# Agent Vault integration

What it does here:

1. **Vaulted card purchase** — the crew buys a data-tool (Proxycurl) credit pack on the tool's regular public website checkout using a card stored in Agent Vault; card details never touch this repo.
2. **Vaulted login** — the crew logs into the tool's account dashboard through Agent Vault's credential vault to retrieve the API key created after purchase.

Docs: <https://docs.agentvault.io>

**Status:** implemented — `src/integrations/agentvault/client.ts` (vaulted `checkout` + `vaultedLogin`). The HTTP shapes are this repo's local contract; confirm them against the Agent Vault docs and adjust `HttpAgentVault`. `MockAgentVault` drives offline rehearsals.
