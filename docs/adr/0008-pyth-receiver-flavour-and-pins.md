# 0008. Pyth receiver flavour and version pins

Date: 27 Sep 2026
Status: **Proposed.** To be decided at the M0 gate (T-05), by editing this record in place, once only, from Proposed to Accepted with the measured facts.

## Context

- **Two receivers.** Since Pyth's 26 Aug 2026 upgrade there are two Solana receiver program-ID sets. The crate's `pro-compatible` feature selects the new one (`rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp`); without it you get the legacy one (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`). Both are deployed on mainnet and devnet.
- **They must match.** The program's `Account<PriceUpdateV2>` owner check must match the receiver the client posts through.
- **Versions.** `pyth-solana-receiver-sdk` 2.0.0 is built on Anchor 1.0.2 and Solana 3.x. `@pythnetwork/pyth-solana-receiver` is at 0.16.0. Pyth's docs lag the code.

## Decision (proposed)

- **Flavour.** Use `pro-compatible` end to end if the TypeScript posting flow produces `Full` updates owned by the upgraded receiver on devnet. Otherwise use legacy.
- **Pins to try first:**
  - `anchor-lang` 1.2.0 and `anchor-spl` 1.2.0
  - `pyth-solana-receiver-sdk` 2.0.0
  - a `litesvm` that resolves with Solana 3.x
  - `@anchor-lang/core` 1.2.0
  - `@pythnetwork/pyth-solana-receiver` 0.16.0
  - `@pythnetwork/hermes-client` 3.1.0
  - `@solana/web3.js` 1.99.0

## To record when accepted

- The flavour and why.
- Exact versions from `Cargo.lock` and `pnpm-lock.yaml`.
- The transactions, compute units and lamports per proof; latency from tick to confirmed proof.
- Whether historical updates verified (RESEARCH.md §8, questions 1–4).

## Consequences

- Whichever flavour wins, the program and every client use it; switching later means a redeploy and a client change.
- If neither flavour gives `Full` on devnet, the BRIEF §6 M0 fallbacks apply: first the Pyth Pro verifier, then a push feed.
