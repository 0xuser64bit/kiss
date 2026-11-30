# Roadmap

What Kiss is for, what it deliberately isn't, what works today, and what comes next. The normative
specs are [PROTOCOL.md](PROTOCOL.md) and [PRICING.md](PRICING.md); the decisions behind them are
in [adr/](adr/).

## The product

Kiss is liquidation cover for perpetual-futures traders on Solana. A trader with a leveraged
position sets a **trigger price** at, or just before, their liquidation price and picks a
**window** (ten minutes to seven days). Competing **makers** quote, over signed RFQ, a premium for a
contract that pays a fixed USDC **payout** if the Pyth price touches the trigger during the window.
One transaction buys it, and at that moment the whole payout is escrowed on-chain. If the price
touches, anyone can post the signed Pyth price that proves it, and the program pays the buyer in the
same instruction. If it doesn't, the escrow goes back to the maker after a grace period.

**Who it's for.**

- **Traders** running 3–10x who want to cover a specific window: overnight, a weekend, an FOMC or
  CPI print. Pricing is honest ([PRICING.md](PRICING.md) §6), so cover is cheap for short windows
  at moderate leverage and expensive for 20x or a week. The chance of liquidation, shown free before
  any purchase, is useful on its own.
- **Makers**: anyone willing to sell fully collateralized tail risk for a premium. Making is
  permissionless: deposit USDC and sign quotes ([PROTOCOL.md](PROTOCOL.md) §8).

**Why it holds up.**

- **No bad debt, by construction.** Every payout is in the vault before its cover exists, so there's
  no liquidation engine, no insurance fund and no pool to drain ([ADR 0003](adr/0003-full-collateral-at-fill.md)).
- **No committee.** A touch is a signed Pyth update that the program verifies; anyone can submit it
  and anyone can re-check it ([ADR 0005](adr/0005-pyth-proof-of-touch.md)).
- **Real price discovery.** Makers compete per request over signed quotes; the program verifies the
  winning signature on-chain in the fill ([ADR 0002](adr/0002-rfq-with-competing-makers.md),
  [ADR 0007](adr/0007-quote-wire-format-and-ed25519.md)).

**What it is not.** Not a perp exchange, an event-prediction venue, a lending or leverage product,
an AMM or a pool, and not insurance: it's a fully collateralized binary contract, and the product
says "cover", never "insurance". It never touches the trader's perp position; it only reads it.

**Out of scope.** AMMs and pools, LP tokens, a perp engine, an order book, leverage on covers, a
secondary market for covers, event (non-price) markets, tokens or points, governance.

## What works today

Running on Solana devnet, in a test USDC mint ([OPERATIONS.md](OPERATIONS.md) has the addresses
and the on-chain evidence):

- **The program**: eight instructions, every test PROTOCOL.md lists, and an invariant test that
  checks solvency and the one-transition rule after each of 12,800 random steps.
- **Two makers** with different volatility models, serving signed quotes over HTTP.
- **The keeper**: proves touches from Pyth's live stream, sweeps Pyth's signed history for any
  second it didn't check live, settles expiries, and has a CLI that proves any cover by hand.
  Local remediation now preserves coverage across short restarts and reports recovery-capacity
  shortfalls (ADR 0018); this change has not been deployed to the running devnet services.
- **Markets**: SOL/USD, ETH/USD and BTC/USD — the three markets both perp venues traded when
  this shipped. Positions are read from Jupiter Perps and, through Phoenix's Hawkeye views, from
  Phoenix Perps; both read-only, from mainnet. Hyperliquid's public info API adds its own
  liquidation prices to the same ticket, without changing the covered feeds.
- **The web app**: a public [risk report](https://setakiss.vercel.app/risk) for any wallet, with a
  browser-local watchlist; the chance of liquidation for Jupiter, Phoenix and Hyperliquid Perps
  positions (read-only) or any trigger; quick cover recipes and a one-transaction buy; a model
  reference beside each signed quote; a global buying-status line that stops the flow when no maker
  can quote; each cover's live chart and proof card; "prove it yourself"; closing a settled cover to
  reclaim its rent; a public ledger; the makers' solvency, live; social cards and Solana Actions
  (Blinks) for covers; plain-language terms, privacy, risk disclosure and a stop-versus-cover page.
- **A quoting kit for anyone**: making is permissionless — deposit USDC, run `apps/maker` with a
  keypair, and sell fully collateralized covers ([MAKERS.md](MAKERS.md)). Two reference makers
  with different volatility models run today.
- **Operations**: `pnpm ops` for a deployment, `pnpm e2e:local` for the whole system on an offline
  validator, `pnpm smoke` for a real purchase through a live site, and eight recorded internal
  security reviews ([SECURITY.md](SECURITY.md) → Review history). A production build refuses a
  custom deployment that does not name its cluster, so it cannot silently render as devnet
  ([SECURITY.md](SECURITY.md) S31).

## Before mainnet

In order. Each is a precondition for real money, not a nice-to-have.

1. **Extension wallets.** Confirm by hand that Phantom, Solflare and Backpack keep the Ed25519
   instruction directly before `fill_quote` ([ADR 0007](adr/0007-quote-wire-format-and-ed25519.md));
   so far only the burner wallet has bought a cover end to end.
2. **An independent audit** of the program, the quote codec and the keeper's proof path. The audits
   so far were internal.
3. **Upgrade authority.** Move it, and the Config admin, to a Squads multisig with a timelock
   ([ADR 0012](adr/0012-admin-powers.md)); publish a verifiable build.
4. **Oracle access for the life of every cover.** The keeper's real-time proofs and its sweep need a
    Pyth API key. Without one it falls back to the keyless push feeds, which can miss a touch that
    lasts less than one update ([SECURITY.md](SECURITY.md)). Provision durable keeper storage and
    validate recovery capacity, filesystem durability and provider throughput before accepting
    covers; a lost volume or over-budget recovery can still miss the proof deadline (ADR 0018).
5. **A capped canary.** Deploy with Circle USDC and a low `max_payout`, buy and resolve real covers,
   then raise the cap ([ADR 0009](adr/0009-networks.md)).
6. **An indexer.** The ledger and the makers' history read every cover account; at mainnet volume
   that needs events and an index ([ADR 0010](adr/0010-stateless-services.md)).

## Next

Roughly in order of value:

- **Auto-rescue**: deposit the payout straight into the trader's margin, so a touch saves the
  position instead of compensating for it.
- **A two-tick or TWAP trip rule**, as an option per cover, for traders who want a touch to mean
  more than one print.
- **A pooled maker vault**, so makers can be passive depositors behind a quoting strategy.

## Known limitations

- **Pyth isn't the venue's oracle.** Jupiter Perps liquidates on its own oracle, so a Pyth trigger
  can touch without a liquidation, or miss one. The app says so beside the number.
- **The model is a model.** Probabilities come from a zero-drift first-passage formula with a stated
  volatility ([PRICING.md](PRICING.md)); they're labelled as such, never as a forecast.
- **The liquidation price is computed**, not read: Jupiter doesn't store it, and borrow fees move it
  over time ([RESEARCH.md](RESEARCH.md) §3).
