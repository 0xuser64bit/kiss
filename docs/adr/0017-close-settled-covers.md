# 0017. The buyer closes a settled cover and takes its rent back

Date: 3 Oct 2026. Supersedes the "covers are never closed" line of [0006](0006-settlement-and-account-lifetime.md).

## Context

A buyer pays the Cover account's rent, 0.00161036 SOL (189 bytes, devnet 3 Oct 2026), and ADR 0006
never refunded it. At small sizes that is the larger cost: 24 hours of 10 USDC of cover on a 10x
long costs about 0.05 USDC of premium (PRICING.md §6) and about 0.19 USD of rent at SOL $119. ADR 0006 kept covers open because the
account's existence is what stops a signed quote's nonce from filling twice, and the web app reads
the history (the ledger, the proofs, the makers' results) from the open accounts.

## Decision

- **`close_cover`** closes a cover and sends its lamports to `cover.buyer`.
- **Only when nothing can change it any more:** the cover is Tripped or Expired, and now is past
  `window_end + grace`. A Tripped cover waits for the deadline too: it keeps the rule simple and
  costs a buyer at most the grace period.
- **The quote can't fill again.** `fill_quote` requires `window_end − (now + start delay) ≥ 60 s`,
  so once `window_end` has passed no quote with that `window_end` can land, whatever its
  `valid_until`; the freed address can't be re-armed by the old signed quote.
- **Only the buyer, by signing.** The account is the public record of a cover; a permissionless
  close would let anyone erase other people's history (the rent would still go to the buyer).
  The keeper doesn't close covers.
- **The record outlives the account.** The fill transaction carries the maker's signed quote in
  its Ed25519 instruction, and the fill and proof transactions log the rest, so the app rebuilds a
  closed cover from them.

## Consequences

- Buyers can recover the rent of every settled cover, in one transaction for many.
- Invariant I1 is unchanged: a Tripped or Expired cover holds no escrow. The invariant test closes
  covers among its random steps.
- Closed covers drop out of `getProgramAccounts` reads: the ledger and the makers' results count
  what is still open, and say so; a closed cover's page reads it from its transactions.
- One more instruction and one more error (`CoverArmed`).
