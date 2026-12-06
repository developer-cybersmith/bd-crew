# People-finder agent

Finds the right contacts at ICP-fit companies via the **Proxycurl API**. The Proxycurl API key is never stored in the repo or in plaintext env: the crew first buys a Proxycurl credit pack on the regular Proxycurl website using an **Agent Vault vaulted card**, then retrieves the API key from the account dashboard through an **Agent Vault vaulted login**. Only the key (not the card or password) is handed to this agent at runtime.

**Implementation:** `src/agents/people_finder/proxycurl.ts` (`findPeople`; `ProxycurlClient` for the live API, `MockPeopleFinder` for rehearsals).
