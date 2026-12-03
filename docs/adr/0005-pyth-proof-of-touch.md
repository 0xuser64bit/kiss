# 0005. Resolution by permissionless Pyth proof-of-touch

Date: 27 Sep 2026

## Context

Kiss has to decide, without trusting anyone, whether a price touched a level during a window.

What the research found (RESEARCH.md §1–2):
- **Pyth works for this.** The Pyth receiver posts any signed update without an age check. The consuming program sees `publish_time` and decides for itself (CONFIRMED in source).
- **The alternatives don't.**
  - Switchboard quotes are bound to recent slot hashes.
  - Chainlink Data Streams needs allowlisting.
  - A program can't read historical state, and raw on-chain state can be manipulated within one transaction.

## Decision

- **YES.** Anyone may submit a `PriceUpdateV2` that meets all of these:
  - verification level `Full`;
  - the cover's feed and exponent;
  - `publish_time` inside `[window_start, window_end]`;
  - `conf/price ≤` the cover's `max_conf_bps`;
  - the price at or beyond the barrier in the cover's direction.

  It is accepted until `window_end + grace`. The payout goes to the buyer (ADR 0006).
- **NO.** Absence has no positive proof. After `window_end + grace`, anyone can settle an armed cover to the maker.
- **How the program reads the update.** It reads `price_message` directly. It never uses `get_price_no_older_than*`, whose age check is relative to *now*, and never relies on `get_price_unchecked` alone, which skips the verification level.
- **One tick is enough in the MVP.** A two-tick or TWAP rule is v2.

## Consequences

- **No committee and no multisig.** Anyone can prove, and a judge can re-run a proof.
- **Liveness.** A real touch that nobody proves before the grace period ends expires. Mitigations:
  - the keeper posts in real time;
  - the grace period is 10 minutes by default;
  - anyone can prove from a historical update (the keeper CLI).
- **Single-tick manipulation.** The Pyth aggregate has this risk. The confidence filter narrows it; it isn't eliminated.
- **Access and cost.** Pyth API access is required since 26 Aug 2026: a free trial, then $500 a month. Whoever runs the keeper needs a key (RESEARCH.md §1).

Postscript (3 Dec 2026). The key is required for the Hermes stream and the Benchmarks sweep, not for
proving as such: the cluster's keyless push feeds also carry proofs (PROTOCOL.md §9), at the cost of
missing a touch that lasts less than one update (ROADMAP.md → Before mainnet, 4).
