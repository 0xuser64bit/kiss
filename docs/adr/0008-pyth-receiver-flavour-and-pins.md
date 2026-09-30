# 0008. Pyth receiver flavour and version pins

Date: 27 Sep 2026
Status: **Accepted** on 1 Oct 2026 at the M0 gate, with the measured facts below (the one in-place edit this record allows).

## Accepted: what was measured (devnet, 1 Oct 2026)

- **Flavour: `pro-compatible`, end to end.** The program is built with the crate's `pro-compatible`
  feature and deployed (`KissVNBh…`); the keeper posts through the same receiver
  (`rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp`), Wormhole receiver (`HDw2E7P8…`) and push oracle
  (`pyt2F414…`). Updates posted that way read back at `Full`, and `prove_touch` accepts them.
- **Exact versions** (`Cargo.lock`, `pnpm-lock.yaml`): `anchor-lang` and `anchor-spl` 1.2.0,
  `pyth-solana-receiver-sdk` 2.0.0, `litesvm` 0.10.0; `@pythnetwork/pyth-solana-receiver` 0.16.0
  (its CommonJS build), `@solana/web3.js` 1.99.0. Hermes is called with `fetch`, so
  `@pythnetwork/hermes-client` and `@anchor-lang/core` aren't dependencies (ADR 0015).
- **A live proof** (the keeper on the Hermes stream, e2e run 7): Pyth published SOL/USD $117.8843 at
  20:31:26 UTC; two transactions wrote and verified the encoded VAA (20:31:27, 20:31:28); a third
  posted the update, proved cover `F7pHf7jT…` and closed both accounts
  (`4mpv61wsrcscuCR6ZNPRpeGKUFaTG9DVCp3KJVNbKKMhmaN5pr5qTddrqpAMC7ysCGGRZHG2P4qGk5noLpi3dgNq`,
  20:31:30). About 4 s from publish to proof on chain, 5.8 s to the keeper's confirmation.
- **Cost per proof:** three transactions (86,635 + 23,698 + 42,615 CU; `post_update` 19,046 and
  `prove_touch` 18,795 of the last), about 48,000 lamports of fees, and no rent kept: the update and
  encoded VAA accounts (0.0037 SOL) are closed in the proof transaction.
- **Historical updates verify:** an update published 60 minutes earlier, fetched from Hermes by
  timestamp, posted and read at `Full` (`cli.ts post --at`), so "prove it yourself" works from
  history (RESEARCH.md §8, questions 1, 2 and 4).

## Context

- **Two receivers.** Since Pyth's 26 Aug 2026 upgrade there are two Solana receiver program-ID sets. The crate's `pro-compatible` feature selects the new one (`rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp`); without it you get the legacy one (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`). Both are deployed on mainnet and devnet.
- **They must match.** The program's `Account<PriceUpdateV2>` owner check must match the receiver the client posts through.
- **Versions.** `pyth-solana-receiver-sdk` 2.0.0 is built on Anchor 1.0.2 and Solana 3.x. `@pythnetwork/pyth-solana-receiver` is at 0.16.0. Pyth's docs lag the code.

## Decision (as proposed, and now taken)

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
