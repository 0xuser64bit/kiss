# 0002. Price discovery by signed RFQ with competing makers

Date: 27 Sep 2026

## Context

- **What the judges asked for.** The Solana Foundation's "Build Fully Onchain Perps" call asks for "Real Price Discovery" through "order books or RFQ systems rather than pool-based pricing", and lists "RFQ with competing makers" as an opportunity.
- **Every trader's strike is different.** Each liquidation price differs, so every cover is a bespoke strike.
- **The alternatives.**
  - A pool or AMM would need liquidity per strike and window, and would carry the jump risk for everyone.
  - An order book would need resting orders at every strike and time.
- **Precedent on Solana.** Jupiter Forecast already quotes prediction markets through several competing prop AMMs.

## Decision

- Makers quote on request over HTTP, sign a 229-byte quote with Ed25519 (ADR 0007), and the buyer fills it on-chain in one transaction.
- There is no pool, AMM, order book or LP token.
- For the hackathon we run two maker bots with different volatility models (PRICING.md §5), so the quote race is real competition.

## Consequences

- **Upsides.**
  - Bespoke strikes cost nothing.
  - Each maker carries its own risk, so no losses are socialized.
  - It matches the Foundation's stated rubric.
- **Makers must be online.** The UI shows maker health and lets the buyer see every quote.
- **The free option on a quote.** A buyer can wait for the price to move before filling. That's bounded by a 10-second quote TTL and maker-safe pricing (PRICING.md §4).
- **Capital efficiency.** Makers lock capital per cover (ADR 0003). A pooled maker vault is a stretch goal.
