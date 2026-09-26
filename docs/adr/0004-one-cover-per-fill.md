# 0004. One cover per fill; the window opens after the fill

Date: 27 Sep 2026

## Context

- **Strikes.** Shared markets with fixed strikes don't fit per-position triggers.
- **Buying after the touch.** A shared market also allows buying after a touch has happened but before anyone has proved it.
- **Clock skew.** Solana's `Clock::unix_timestamp` and Pyth's `publish_time` come from different clocks. A buyer who watches the stream could fill a still-valid quote a second after the price crossed.

## Decision

- Each fill creates its own `Cover` PDA, `[b"cover", maker, nonce]`, with the terms of the quote.
- `window_start = fill time + start_delay_secs` (default 3 s, bounded 0–60). A proof must have `publish_time ≥ window_start`.

## Consequences

- No price published before the fill, or within the start delay after it, can trip a cover. "Buy after the touch" is closed.
- No shared market means no shared-liquidity problem.
- **Costs.** Each cover is its own account: about 0.0016 SOL of rent, paid by the buyer. Covers aren't tokens, so there's no secondary market in the MVP.
