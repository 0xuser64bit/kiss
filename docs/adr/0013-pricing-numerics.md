# 0013. Float64 pricing in a pure package; integers on-chain; maker-safe rounding at the edges

Date: 27 Sep 2026

## Context

Airbag's ADR 0008 kept the risk math in float64 in one pure package, converting to integers at the exchange edge with safe rounding. The same code has to run in the makers, the keeper and the browser. The program needs no pricing at all.

## Decision

- **`packages/pricing`.** Float64, pure, no dependencies, human units.
- **`N(x)`.** Implemented with a published double-precision `erfc`, with the source cited.
- **Integers only at the edges.**
  - `premium = ceil(payout × ask)`: rounding up is safe for the maker.
  - Barriers are converted to fixed point exactly, or rejected.
- **The program never prices.** It compares integers.
- **Golden vectors.** From an independent Python implementation (PRICING.md, appendix), asserted to:
  - 1e-9 absolute for probabilities;
  - exactly for premiums;
  - 1e-6 relative for deltas.

## Consequences

- The browser, the makers and the keeper agree to the last displayed digit.
- The golden tests catch any formula drift.
- Float64 limits precision to about 1e-15 relative, far below any tolerance that matters here.
