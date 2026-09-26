# 0003. Every payout is escrowed in full at the fill

Date: 27 Sep 2026

## Context

A binary payoff jumps from 0 to 1, and a liquidation can't execute across a jump.
- **The theory.** "Any leverage L > 1 creates account shortfalls at adverse resolution" (arXiv 2605.10400). Leverage decay reduced pooled drawdown by only 5.1% in its backtests.
- **Practice.** Perp v1's vAMM ended in bad debt and a halt. Drift lost about $285M in April 2026, so Solana users are wary of anything that can go insolvent.
- **The robust alternative.** Hyperliquid's HIP-4 outcome markets are fully collateralized, with zero leverage and zero liquidation risk.

## Decision

- At fill, the buyer's premium goes into the vault, and the maker's free balance drops by `payout − premium`. The vault therefore holds the full payout for every armed cover.
- Covers carry no leverage, no margin and no liquidation, and there is no insurance fund.

## Consequences

- **Solvency is an identity, not a hope:** `vault = Σ Maker.free + Σ armed payouts` (PROTOCOL.md I1), checked by a property test after every random step.
- Nothing ever needs liquidating, so solvency doesn't depend on a keeper.
- **Makers lock capital.** Per cover, a maker locks `payout − premium`. That's capital-inefficient, and it is the price of never having bad debt.
- **The buyer's leverage is the payout-to-premium ratio.** For example, 190x on a cover priced at 0.52%. That is the product.
