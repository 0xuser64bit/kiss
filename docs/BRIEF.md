# Tripwire: build brief

You are the founding engineer on Tripwire. This file is the source of truth for what we're building,
why, and the constraints: scope, milestones, gates and hackathon rules. The normative specs are
[PROTOCOL.md](PROTOCOL.md) (the program, the quote wire format, the maker API) and
[PRICING.md](PRICING.md) (the math and its golden vectors). Where a spec and this brief disagree, the
spec wins and this brief is corrected in the same commit, with a row in
[STATUS.md](STATUS.md) → Corrections.

Owner: Arth (solo founder). Written 27 Sep 2026. **Submit by 8 Oct 2026, 12:00 UTC.** The hackathon
stores its deadline as 9 Oct 2026 00:00 UTC (8 Oct 8:00 pm ET, 9 Oct 05:30 IST); its rules aren't
published yet and its dates have slipped once, so we plan against the earliest reading. We are
building a real product, not a throwaway demo, but the deadline is fixed.

---

## 1. The product in one paragraph

Tripwire is liquidation cover for perpetual-futures traders on Solana. A trader with a leveraged
position sets a **trigger price** at, or just before, their liquidation price and picks a **window**
(one hour to seven days). Competing **makers** quote, over signed RFQ, a price for a contract that pays
a fixed USDC **payout** if the Pyth price touches the trigger during the window. One transaction buys
it, and at that moment the whole payout is escrowed on-chain. If the price touches, **anyone** can
post the signed Pyth price that proves it, and the program pays the buyer in the same instruction. If
it doesn't, the escrow goes back to the maker after a grace period. Tagline: **"Set a tripwire at your
liquidation price."**

### Why it works

- **The pain is universal and unserved.** Every leveraged position has a liquidation price and every
  Solana perp app displays it; none sells protection against it. Solflare's perps page offers "no
  liquidation protection beyond user stops", and stops aren't guaranteed fills. Our research found no
  liquidation-cover or guaranteed-stop product on Solana or Hyperliquid (absence of evidence, not
  proof). On 10–11 Oct 2025, $3.21B was liquidated in 60 seconds.
- **A liquidation is a price touch, and touch contracts already trade.** Polymarket's "What price will
  Bitcoin hit in March 2026" market did $99.6M. Those markets resolve on one exchange's one-minute
  candle (Binance BTC/USDT highs), and Polymarket's up/down markets were pushed across the strike in
  the last seconds before moving to a Chainlink TWAP in Aug 2026.
- **Solana can prove a touch without a committee.** Pyth's pull oracle lets anyone post a signed price
  update from any moment; the Pyth receiver verifies the signatures, and our program checks the
  verification level, the feed, the timestamp and the price itself. "Did SOL trade at or below $183.20
  between 14:00:03 and 14:10:00 UTC?" becomes a transaction any user can submit and any judge can
  re-run.
- **Full collateral removes the failure mode that sank everyone else.** The payout is escrowed at the
  fill, so there's no liquidation engine, no insurance fund and no bad debt, ever. Designs that let a
  protocol carry the jump found bad debt (Perp v1's vAMM; the 2026 resolution-aware-perp backtests,
  where leverage decay cut pooled drawdown by only 5.1%). Hyperliquid's HIP-4 outcome markets are fully
  collateralized for the same reason.

Sources for every claim: [RESEARCH.md](RESEARCH.md) §7.

### Who it's for

- **Traders** running 3–10x on Jupiter Perps (Phoenix next) who want to cover a specific window:
  overnight, a weekend, an FOMC or CPI print. Pricing is honest (§2), so cover is cheap for short
  windows at moderate leverage and expensive for 20x or a week.
- **Makers**: anyone willing to sell tail risk for a premium, fully collateralized. For the hackathon,
  two bots we run with different volatility models, so the RFQ has real competition.
- **Judges**, chosen by the Solana Foundation. The Foundation's "Build Fully Onchain Perps" call asks
  for fully on-chain execution, "RFQ systems rather than pool-based pricing", Solana-first revenue, and
  open, verifiable core contracts. Tripwire is all four.

### What it is not

Not a perp exchange, not an event-prediction venue, not a lending or leverage product, not an AMM or
a pool, and not insurance: it's a fully collateralized binary contract, and the UI says "cover", never
"insurance". In the MVP it never touches the trader's perp position; it only reads it.

---

## 2. Honest pricing is the pitch

Chance that SOL touches the trigger within the window, for a long opened at $200 with volatility at
60% ([PRICING.md](PRICING.md) §2, exact first-passage formula, zero drift):

| Position (trigger) | 1 h | 24 h | 3 d | 7 d |
|---|---|---|---|---|
| 5x long ($162) | < 0.0001% | < 0.0001% | 0.012% | 1.24% |
| 10x long ($182) | < 0.0001% | 0.28% | 8.69% | 26.9% |
| 20x long ($191) | < 0.0001% | 14.6% | 40.6% | 59.3% |

At our makers' default markup, 24 hours of cover for the 10x long costs $0.52 per $100 of payout; a
week costs $31.09, and 24 hours at 20x costs $16.98. So the product is for 3–10x traders covering a
specific window, not for 50x degens. The probability itself, shown free before any purchase ("your
position has a 0.28% chance of liquidation in the next 24 hours"), is the hook.

---

## 3. How it works

[PROTOCOL.md](PROTOCOL.md) is normative; this is the shape.

```
maker     ── maker_deposit ────────────────────────────► Maker.free (USDC in the vault)
buyer     ── POST /quote to every maker ───────────────► signed quotes (Ed25519 over 229 bytes)
buyer     ── one tx: [Ed25519 verify(quote)] [fill_quote]
              premium: buyer → vault
              payout − premium: Maker.free → escrow        Cover = Armed
              window = [fill time + start delay, window_end]
anyone    ── [Pyth post_update] [prove_touch] ──────────► vault → buyer: payout; Cover = Tripped
              (price_update: Full, same feed, publish_time in window, price at/beyond trigger,
               submitted by window_end + grace)
anyone    ── settle_expired, after window_end + grace ───► Maker.free += payout; Cover = Expired
```

The rules that make it safe are listed once, in [AGENTS.md](../AGENTS.md) → Invariants, and
specified in [PROTOCOL.md](PROTOCOL.md) §5.

---

## 4. Scope

### MVP (must ship)

1. **Program** `tripwire`: `initialize`, `update_config`, `maker_deposit`, `maker_withdraw`,
   `fill_quote`, `prove_touch`, `settle_expired`, with every test in PROTOCOL.md and the invariant
   property test.
2. **Two maker bots** (fixed and EWMA volatility) serving signed quotes over HTTP.
3. **Keeper**: proves touches from the live Pyth stream, settles expiries, and has a CLI to prove any
   cover from a historical update ("prove it yourself").
4. **Jupiter Perps reader**: find a wallet's positions on mainnet, compute the liquidation price, show
   touch probability for 1 h, 24 h, 3 d and 7 d. Manual entry works without a position.
5. **Web app**: cover ticket (position or manual → trigger → window → payout → quote race → buy), my
   covers, cover detail with a live chart and a proof card, makers page, how-it-works page.
6. **Deployed on devnet with a live URL**, services hosted until judging ends (23 Oct). An optional,
   capped mainnet canary if the owner approves.

### Stretch (only after the M4 freeze is green and time remains)

- Phoenix positions (read-only via Hawkeye, mainnet).
- Auto-rescue: the payout is deposited into the trader's Phoenix margin via the Rise SDK CPI to save
  the position before liquidation. The strongest v2 story; depends on Phoenix access.
- A Blink for a cover (renders on dial.to; X unfurl needs Dialect registry approval).
- Two-tick or TWAP trip rule. Closing covers after quote expiry to refund rent. Events plus an indexer.
  A pooled maker vault.

### Out (do not build)

AMM, pool, LP token, perp engine, order book, leverage on covers, a secondary market for covers,
event (non-price) markets, Kalshi/DFlow integration, tokens or points, governance, a mobile app, AI
chat, multi-collateral, notifications.

---

## 5. Stack

The ADRs in [adr/](adr/) are normative; this is the summary.

| Layer | Choice | ADR |
|---|---|---|
| Program | Anchor 1.2 (Rust, Solana 3.x crates), tests in Rust on LiteSVM | [0001](adr/0001-anchor-program-and-typescript-monorepo.md) |
| Price discovery | Signed RFQ, competing makers; no pool, AMM or order book | [0002](adr/0002-rfq-with-competing-makers.md) |
| Collateral | Full collateral at fill | [0003](adr/0003-full-collateral-at-fill.md) |
| Market shape | One cover per fill, bespoke terms, window opens after the fill | [0004](adr/0004-one-cover-per-fill.md) |
| Resolution | Permissionless Pyth proof-of-touch; NO by absence after grace | [0005](adr/0005-pyth-proof-of-touch.md) |
| Settlement | Proof pays the buyer in the same instruction; expiry credits the maker | [0006](adr/0006-settlement-and-account-lifetime.md) |
| Quotes | 229-byte wire format, Ed25519 instruction introspection | [0007](adr/0007-quote-wire-format-and-ed25519.md) |
| Oracle pins | Pyth receiver flavour and crate versions, decided at the M0 gate | [0008](adr/0008-pyth-receiver-flavour-and-pins.md) |
| Networks | Devnet program, mainnet reads, Surfpool locally, optional capped canary | [0009](adr/0009-networks.md) |
| Services | Maker bots and keeper hold no state; the chain is the database | [0010](adr/0010-stateless-services.md) |
| Web | Next.js 16, CSS custom properties, wallet-adapter, web3.js 1.x, `@anchor-lang/core` | [0011](adr/0011-web-app.md) |
| Admin | Pause and tune new covers only; can never move funds | [0012](adr/0012-admin-powers.md) |
| Numerics | Float64 pricing in a pure package; integers on-chain; maker-safe rounding | [0013](adr/0013-pricing-numerics.md) |

TypeScript everywhere off-chain: Node 24 runs `.ts` directly, pnpm 11 workspaces, no build step for
packages, Biome, Vitest with fast-check (the Airbag conventions, ADR 0001).

---

## 6. Milestones and gates

Backlog items (T-nn), owner items (O-n) and gate results live in [STATUS.md](STATUS.md). A gate is a
stop point: fill its table, then stop for the owner.

| Milestone | Dates (2026) | Deliverable | Gate |
|---|---|---|---|
| **M0** Spike | 27–28 Sep | Toolchain, workspace, a throwaway program that reads a posted Pyth update, live and historical posts measured | Below |
| **M1** Program | 28–30 Sep | `programs/tripwire` complete per PROTOCOL.md, invariant test, first audit pass, devnet deploy | Every PROTOCOL.md test and the invariant (≥ 10,000 steps) green; audit findings fixed or ticketed; program initialized on devnet |
| **M2** Services | 30 Sep – 1 Oct | `packages/pricing`, `packages/sdk`, two makers, keeper, devnet end-to-end script | `pnpm e2e:devnet` green twice in a row: a real touch paid, an expiry credited, the invariant checked on-chain after every step |
| **M3** Positions | 1–2 Oct | `packages/jupiter`, liquidation probabilities | Liquidation price within 0.5% of Jupiter's UI for the owner's position (O-4), or an exact match to the reference implementation on captured fixtures |
| **M4** Web | 2–4 Oct | The app, feature freeze at 4 Oct 23:59 UTC | From wallet connect to an armed cover in under 60 s on devnet; a real touch shows its proof card; usable at 375 px; axe clean on key pages |
| **M5** Ship | 5–8 Oct | Audit re-pass, hosting, optional canary, README, videos, submission | Audit clean; live URL works in a fresh browser; services healthy; videos cut; submitted by 8 Oct 12:00 UTC |

The hackathon probably launches around 2 Oct. That day: read the published rules and bounties,
correct this brief, and re-plan.

### M0 gate

| Check | Pass |
|---|---|
| A live Pyth update posted and read at `Full` by our program on devnet (or Surfpool) | Signatures recorded; level `Full` |
| A historical update (≥ 30 minutes old) posted and read at `Full` | Signatures recorded; `publish_time` logged |
| One receiver flavour end to end; crates and npm packages resolve together with Anchor 1.2 | ADR 0008 accepted with versions |
| The Pyth API key works for the stream and for historical updates | Observed rate limits noted |
| Cost and latency per proof | Lamports, transaction count, milliseconds from tick to confirmed proof |

- **GO** if live proofs work. Historical proofs are strongly wanted but optional. Without them, the
  keeper posts at the moment of crossing, and "prove it yourself" is limited to live updates.
- **NO-GO** if neither receiver flavour yields `Full` on devnet. Then try the Pyth Pro verifier (same
  program ID on devnet, Ed25519-signed payloads). If that also fails, stop and decide with the owner.
  The last resort is a sponsored push feed observed at a crank, which weakens "touch" to "observed at
  a crank".

---

## 7. Hackathon rules that constrain the build

Source: the hackathon page (fetched 26 Sep 2026) and the Stocklana hackathon, which ran on the same
platform. Details and links in [RESEARCH.md](RESEARCH.md) §6. **Re-verify all of this when the Perps
rules publish.**

- **Prizes.** One main track: $50k / $30k / $20k. No honorable mentions.
- **Sponsors.** OrbitFlare (free RPC) is the only sponsor today, and it isn't judged. Its free plan
  runs one week from launch, so nothing that must work during judging (until about 23 Oct) may
  depend on it.
- **Judging.** Judges chosen by the Solana Foundation score each entry 1–10, with no published
  weights. The platform's stated criterion is "could this be a real app that people will actually
  use?": a real user and problem, a working end-to-end demo, a reason it belongs on Solana, execution
  quality.
- **What to submit.** At least one link, plus optional extras: a pitch video of 3 minutes max, a
  technical video of 5 minutes max, and a live demo on devnet or mainnet. Edits are allowed until
  close; late entries are rejected.
- **Eligibility.** "Original work"; open-source components are fine if disclosed. Solo entries are
  fine, one submission per team.
- **Build window.** Nothing on the page bans pre-launch code, but the window is probably 2–9 Oct.
  Commit small and often with honest dates, and disclose the start date (27 Sep) in the README.
- **Colosseum World's Fair.** Its build period runs until 12 Oct, with a Solana track of 10 × $10k. It
  may accept the same project; check its rules before submitting there.

---

## 8. Demo

[DEMO.md](DEMO.md) is the script. One real mainnet Jupiter position read from chain, a quote race
between two makers, a buy, then a real touch on camera on a 10-minute ±0.15% demo cover, the signed
Pyth proof in the explorer and the payout landing. Nothing in the video is mocked.

---

## 9. Risks

| Risk | Trigger | Response |
|---|---|---|
| Pyth's post-upgrade path doesn't verify on devnet | M0 checks fail | The M0 fallbacks, in order; decide with the owner |
| Pyth API trial ends before judging ends | Trial shorter than 23 Oct | Budget one month of Starter ($500), or ask Pyth for hackathon access (O-1) |
| Anchor 1.2, the Pyth SDK and LiteSVM don't resolve together | `cargo` resolution fails in T-02 | Pin a set that resolves and record it in ADR 0008; never below Anchor 1.0 |
| Devnet faucets are rate-limited | Under ~6 SOL | GitHub-authenticated faucet; shrink the binary; do most testing on LiteSVM and Surfpool |
| Devnet USDC is scarce | Circle faucet caps | A test mint labelled tUSDC (the mint is fixed at `initialize`); say so on screen |
| Jupiter's liquidation formula differs from its UI | M3 mismatch over 0.5% | Manual trigger entry stays first-class; label the number "estimated" |
| Nothing touches while recording | Quiet market | Arm both up and down demo covers; record several takes; use whichever of SOL and BTC is moving |
| Scope creep | Anything outside §4 MVP before the M4 gate | Stop; move it to Stretch |
| Demand is unproven | — | Honest pricing on screen; the free probability readout is the product's first use |
| Published rules add constraints | Launch day | Re-plan that day; correct this brief |

---

## 10. Things only the owner can do

Tracked with their state in [STATUS.md](STATUS.md) → Owner checklist:

- The Pyth API key.
- Faucet SOL and USDC.
- A small real Jupiter position.
- Hosting and RPC accounts.
- The hackathon registration and dashboard.
- Approving any deploy, mainnet transaction or push.
- The design direction.
- The AI disclosure review.
- Recording or approving the videos.

---

## 11. What a judge should remember

"They made Solana leverage survivable: cover a trader buys in one transaction, that no maker can
default on, and that anyone can resolve with a signed Pyth price."
