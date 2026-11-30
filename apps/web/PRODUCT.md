# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: a perps trader with a live leveraged position** (3–10x on Jupiter, Phoenix or Hyperliquid Perps)
  who wants to cover a specific window: overnight, a weekend, an FOMC or CPI print. They arrive
  with a wallet, want to know how likely their liquidation is, and may buy cover in one
  transaction. The first screen serves this person first: the landing page, whose live instrument
  gives the chance of liquidation for a long or short at 3x to 20x and opens the ticket (/cover)
  on those terms.
- **Makers**: anyone selling fully collateralized tail risk for a premium. Today, two bots with
  different volatility models.

## Product Purpose

Kiss is liquidation cover for perpetual-futures traders on Solana. A trader picks a trigger price at
or just before their liquidation price, a window (ten minutes to seven days) and a payout; competing
makers quote a premium over signed RFQ; one transaction buys the cover and escrows the whole payout
on-chain. If Pyth's price touches the trigger in the window, anyone can post the signed price that
proves it and the buyer is paid in the same instruction; otherwise the escrow returns to the maker
after a grace period. Success: a trader understands their liquidation risk as a number, and can buy
cover that no maker can default on and anyone can resolve.

## Positioning

- The chance of liquidation, shown free before any purchase, is the hook; honest pricing is the pitch.
- Every payout is funded before the cover exists: no pool, no liquidation engine, no bad debt.
- Resolution is a signed Pyth price anyone can post and anyone can check: no committee, no single
  exchange's candle.
- No liquidation-cover or guaranteed-stop product was found on Solana or Hyperliquid (absence of
  evidence, not proof; docs/RESEARCH.md §5).

## Operating Context

- Positions are read from **mainnet** (Jupiter Perps directly; Phoenix Perps through its Hawkeye
  views); covers run on **devnet** until the mainnet preconditions in docs/ROADMAP.md are met.
  Every number says where it came from: mainnet position, devnet cover, or model.
- Wallets: Phantom, Solflare, Backpack through Wallet Standard.
- The trader compares two makers' quotes, each valid for about 10 seconds, then signs one
  transaction. After buying, they watch the cover until it trips or expires, and can verify a proof
  themselves.

## Capabilities and Constraints

- **Terms** (docs/PROTOCOL.md §1): cover, trigger price (the barrier), window, grace, payout, premium,
  maker, buyer, proof; statuses Armed, Tripped, Expired. The UI says "cover", never "insurance".
- Feeds: SOL/USD, ETH/USD and BTC/USD, the three markets Jupiter and Phoenix Perps trade.
  Directions: Down covers a long, Up covers a short.
- A trigger defaults to the liquidation price with a 0.5% buffer, so the cover trips a little before
  the venue liquidates. Jupiter's own oracle is not Pyth, so a Pyth trigger can miss or precede a
  venue liquidation; the UI says so beside the number.
- Probabilities come from a zero-drift first-passage model with a stated σ; they are labelled as a
  model, never as a forecast.
- Public surfaces: `/risk` reads any wallet's positions and shows liquidation distance and touch
  chance; the watchlist is saved only in `localStorage`; the ticket offers quick cover recipes and a
  model reference beside each signed quote; buying stops when no maker can quote. Terms, privacy,
  risk disclosure and a stop-versus-cover comparison are served with the app.
- Out of scope (docs/ROADMAP.md): AMM, pool, perps engine, leverage on covers, a secondary market,
  event markets, tokens, server-side notifications, a mobile app.
- Secrets (Pyth API key, mainnet RPC) stay in server route handlers.

## Brand Commitments

- Name **Kiss**; tagline **"Set a kiss at your liquidation price."**
- Voice: the wordplay lives in the tagline and the wordmark only. Every control, status, amount and
  error uses plain trading language.

## Evidence on Hand

- The normative specs and golden vectors (docs/PROTOCOL.md, docs/PRICING.md), and the probability
  and premium tables in PRICING.md §6.
- Market claims with sources in docs/RESEARCH.md §5 (10–11 Oct 2025: $3.21B liquidated in 60 s).
- No customers, testimonials, volumes or partners exist; none may be implied.

## Product Principles

1. The risk number comes first and is honest: model, σ and "no drift" are always shown.
2. Nothing is mocked or implied: every figure is traceable to a chain read, a signed quote or the
   model.
3. The proof is the product: a tripped cover shows exactly which signed price paid it.
4. One transaction, fully funded: the buyer always sees the escrow and the premium from the signed
   quote, never from a maker's JSON.

## Accessibility & Inclusion

- Usable at 375 px and by keyboard alone; axe clean on the key pages.
- Numbers use tabular figures; status never relies on color alone.
