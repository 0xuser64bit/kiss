# 0010. Maker bots and keeper hold no state: the chain is the database

Date: 27 Sep 2026

## Context

Airbag's engine owned its state in SQLite, because Perpl's state lived off-chain behind an API. Here every money state lives in program accounts, and prices come from Pyth streams.

## Decision

- **No database.** The maker bots and the keeper keep none. On start they rebuild everything from chain reads (`getProgramAccounts` with `memcmp` filters, PROTOCOL.md §3.4) and the Pyth stream.
- **Keys.**
  - A maker holds its authority key, which signs quotes and moves only its own balance.
  - The keeper holds a fee-payer key and nothing else.
- **Hosting.** Services on Fly.io with health checks, as in Airbag; the web app on Vercel.

## Consequences

- Safe to crash or restart, nothing to migrate, few secrets.
- The keeper polls `getProgramAccounts`. That's fine at hackathon scale; v2 can switch to account subscriptions or an indexer.
- There's no quote history beyond the makers' JSON-line logs.
