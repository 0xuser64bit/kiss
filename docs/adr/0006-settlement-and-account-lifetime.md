# 0006. A proof pays the buyer in the same instruction; expiry credits the maker; covers are never closed

Date: 27 Sep 2026

## Context

Fewer states and instructions mean fewer bugs. Payouts shouldn't wait for the buyer to come back. Makers want capital to recycle into new quotes. A quote's nonce must never be reusable.

## Decision

- **`prove_touch` pays the buyer in the same instruction.** There is no separate claim: `Tripped` means paid. The payout goes to any USDC token account the buyer owns.
- **`settle_expired` credits `Maker.free`** and moves no tokens. The maker withdraws when it wants, or quotes again with the same capital.
- **Time is partitioned.** `prove_touch` succeeds only while now ≤ `window_end + grace`; `settle_expired` only after. They can never race.
- **Covers are never closed in the MVP.** The PDA's existence is what stops a quote's nonce from being filled twice.

## Consequences

- Three states: Armed, Tripped, Expired. The keeper can deliver payouts while the buyer is offline.
- Finality is deterministic at `window_end + grace`.
- **Rent isn't refunded.** A buyer pays about 0.0016 SOL per cover. v2 can close covers once `valid_until` has passed, since the quote can no longer be filled, and refund the rent.
- **A missing USDC account.** If the buyer has closed their USDC account, a proof needs an ATA create first; the keeper adds it idempotently. A frozen account can't be paid, so the cover can end up expiring (SECURITY.md).
