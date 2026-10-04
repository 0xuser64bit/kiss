# 0009. Program on devnet, positions read from mainnet, Surfpool locally, optional mainnet canary

Date: 27 Sep 2026

## Context

- **Where the positions are.** Jupiter Perps has no public devnet, and Phoenix's read program is mainnet-only.
- **Faucets.** Devnet SOL and USDC faucets are rate-limited.
- **What the judges expect.** A live demo. Sponsors on the same platform said "Working code on mainnet beats slides".
- **Tooling.** Surfpool 1.2.1, a mainnet-fork validator, is installed.

## Decision

- **The hackathon deployment is on devnet.**
  - USDC: Circle devnet USDC if the faucet provides enough; otherwise a test mint labelled **tUSDC**. The mint is fixed at `initialize`; the devnet deployment chose tUSDC (docs/OPERATIONS.md).
  - Jupiter positions are read from **mainnet**, read-only, through a server-side RPC.
- **Local development.**
  - LiteSVM for program tests.
  - Surfpool for integration against real Pyth and Jupiter accounts.
  - Devnet for the end-to-end gate.
- **An optional mainnet canary** with `max_payout` = 10 USDC, deployed only with the maintainers' approval.

## Consequences

- **The demo spans two clusters.** It reads from mainnet and writes to devnet. The UI labels both, the README says so, and devnet covers are disclosed as not being real money.
- A canary, if approved, turns "works on devnet" into "works with real money, capped".
