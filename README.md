# Kiss

![Kiss: set a kiss at your liquidation price](apps/web/app/opengraph-image.png)

**Set a kiss at your liquidation price.** Kiss is liquidation cover for Solana perps: a fully
collateralized contract that pays you if the price touches your trigger during a window you choose.
Competing makers quote it over signed RFQ, one transaction buys it, and anyone can resolve it with a
signed Pyth price.

> **Status:** running on Solana devnet with a test USDC mint, at
> [setakiss.vercel.app](https://setakiss.vercel.app). Not audited by a third party and not deployed
> on mainnet; [docs/ROADMAP.md](docs/ROADMAP.md) lists what has to happen first.

## How it works

1. **See the risk.** Connect a wallet and Kiss reads your Jupiter and Phoenix Perps positions
   (SOL, ETH or BTC) from mainnet, computes the liquidation price, and shows the chance Pyth's
   price touches it in the next hour, day, three days and week. Or pick any trigger.
2. **Choose the cover.** A trigger (by default just before your liquidation price), a window from
   ten minutes to seven days, and a payout.
3. **Buy the best quote.** Makers answer with Ed25519-signed quotes; your browser checks each one,
   and you buy the best in one transaction. The program verifies the maker's signature and escrows
   the whole payout before the cover exists.
4. **A touch pays at once.** If the price touches the trigger during the window, anyone (the keeper,
   you, a stranger) can post the signed Pyth update. The program checks it and pays the buyer in the
   same instruction.
5. **No touch, no payout.** After the window and a short grace period, the escrow returns to the
   maker, and the buyer can close the cover to reclaim its rent.

There's no pool, no liquidation engine and no insurance fund. Nothing can go into bad debt, because
every payout is funded before its cover exists.

**Honest pricing.** The chance of a touch for a SOL long opened at $200 at 60% volatility, from the
exact first-passage formula with no drift ([PRICING.md](docs/PRICING.md) §6):

| Position (trigger) | 1 h | 24 h | 3 d | 7 d |
|---|---|---|---|---|
| 5x long ($162) | < 0.0001% | < 0.0001% | 0.012% | 1.24% |
| 10x long ($182) | < 0.0001% | 0.28% | 8.69% | 26.9% |
| 20x long ($191) | < 0.0001% | 14.6% | 40.6% | 59.3% |

So cover is cheap for a specific window at moderate leverage (24 hours for the 10x long costs
about $0.52 per $100 of payout) and expensive for 20x or a week, as it should be.

## The same primitive, read as a market

A cover is a fully collateralized binary contract on a price event — which makes Kiss, in
mechanism, a prediction market that any trigger can create: not a fixed strike list, but any
price at two decimals, any window from ten minutes to seven days, each priced by competing
makers over signed RFQ. Touch markets have proven demand at scale (Polymarket's BTC price
markets ran to about $99.6M), and Kiss keeps the two properties those books struggle with
([RESEARCH.md](docs/RESEARCH.md) §5 has the sources):

- **Payouts exist before the contract does.** Every cover's whole payout is escrowed at the fill,
  the zero-leverage design Hyperliquid's HIP-4 outcome markets also chose. A pooled book can owe
  more than it holds; escrow never can.
- **Resolution is a signature, not a venue.** Incumbent touch markets resolve on one exchange's
  one-minute highs — which moved an estimated $8.2M in the last seconds of trading before a
  Chainlink TWAP replaced them — and Kiss settles on any signed Pyth update from inside the
  window, posted by anyone, checked by the program against the cover's own feed, window and
  confidence limit.

The perps side is the point: the same instrument, aimed at a trader's liquidation price, is
liquidation cover. Jupiter's and Phoenix's position accounts are public, so the app reads a
real position and sets the trigger just before its liquidation.

## Why Solana

- **Pyth's pull oracle.** A signed price update from any moment in the window can be verified
  on-chain, so a touch is a proof: not a committee vote, not one exchange's candle.
- **The Ed25519 precompile and instruction introspection.** A maker's off-chain quote is verified
  on-chain and filled atomically: RFQ with competing makers, settled fully on-chain.
- **Cheap transactions.** Every trader gets a contract with their own trigger and window, not a
  shared market with a few fixed strikes.
- **The positions are public.** Jupiter Perps custody and position accounts can be read directly,
  Phoenix's Hawkeye program answers any wallet's margin and liquidation price on-chain, and
  Hyperliquid's public info API returns its own liquidation price, so Kiss can read a real position
  from several venues and set the trigger just before it.

## Architecture

```
 makers ── signed quotes ──► web app ◄── positions ── Jupiter · Phoenix · Hyperliquid (read-only)
   │                            │
   │ deposit USDC               │ one tx: Ed25519 verify + fill_quote
   ▼                            ▼
 ┌──────────────────────────────────────────────────────────┐
 │ kiss program: Config · Maker balances · Covers · vault   │
 │   fill_quote      → Armed     (the payout escrowed)      │
 │   prove_touch     → Tripped   (the buyer paid)           │
 │   settle_expired  → Expired   (the maker credited)       │
 └──────────────────────────────────────────────────────────┘
   ▲
   │ signed price updates
 keeper ◄── Pyth (Hermes stream, Benchmarks history, push feeds)
```

| Component | Path | What it does |
|---|---|---|
| Program | [`programs/kiss`](programs/kiss) | Eight instructions, LiteSVM tests, and an invariant test of solvency over random sequences |
| Pricing | [`packages/pricing`](packages/pricing) | Touch probability, premiums, volatility; pure, no I/O |
| SDK | [`packages/sdk`](packages/sdk) | The quote codec, instruction builders, account decoding, Pyth and RPC helpers |
| Jupiter | [`packages/jupiter`](packages/jupiter) | Read-only Jupiter Perps positions and their liquidation prices |
| Phoenix | [`packages/phoenix`](packages/phoenix) | Read-only Phoenix Perps positions and liquidation prices, through Hawkeye's on-chain views |
| Maker | [`apps/maker`](apps/maker) | An RFQ server that prices and signs quotes |
| Keeper | [`apps/keeper`](apps/keeper) | Proves touches live and from history, settles expiries; a CLI to prove any cover |
| Web | [`apps/web`](apps/web) | The Next.js app: risk report, cover ticket, maker and ledger surfaces |
| Scripts | [`scripts`](scripts) | `pnpm ops`, the local stack, end-to-end runs and the smoke test |

The services hold no money state: the chain is the database ([ADR 0010](docs/adr/0010-stateless-services.md)).
The public [risk report](https://setakiss.vercel.app/risk) reads any wallet's positions without a
connection; a browser-local watchlist is the only product state Kiss keeps, and it never leaves the
device. The ticket offers quick cover recipes, shows a model reference beside each signed quote, and
stops buying honestly when no maker can quote. Plain-language
[terms](https://setakiss.vercel.app/terms), [privacy](https://setakiss.vercel.app/privacy),
[risk disclosure](https://setakiss.vercel.app/risk-disclosure) and a
[stop-versus-cover comparison](https://setakiss.vercel.app/stop-vs-cover) are served with the app.
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the flows and failure modes.

## Run it locally

You need Node 24 and pnpm 11. For the program you also need Rust (pinned in
`rust-toolchain.toml`), Solana CLI 3.1, anchor-cli 1.2.0 and, for the local stack, Surfpool 1.8.0.
No accounts, keys or tokens are required.

```bash
pnpm install
pnpm check            # lint, typecheck, TypeScript tests, program build and Rust tests
pnpm e2e:local        # the whole system on an offline validator, checked step by step
```

`pnpm e2e:local` deploys the real program to Surfpool and starts both makers and the keeper from
their production entry points. A buyer races the makers' signed quotes and buys covers; a touch
follows, which the keeper proves and pays, then an expiry, which it settles, and the buyer closes a
settled cover. Solvency is checked to the unit after every step.

To use the web app against the same kind of stack:

```bash
pnpm dev:local        # validator, makers and keeper; prices mirrored from mainnet
pnpm dev:web          # then open http://localhost:3000
```

On a test cluster the app offers a burner wallet and a test-USDC faucet, so the whole flow works
without a browser extension. `KISS_LOCAL_PRICE=walk pnpm dev:local` swaps the mirrored prices for a
random walk, to touch a trigger quickly. Copy `.env.example` to `.env` to point anything at devnet
or your own deployment.

## Check a cover yourself

Every cover's terms and outcome are on chain, and a tripped cover records the signed price that
paid it:

```bash
node apps/keeper/src/cli.ts show --cover <address>
node apps/keeper/src/cli.ts prove --cover <address> --scan --dry-run   # needs PYTH_API_KEY
```

[docs/OPERATIONS.md](docs/OPERATIONS.md) has the devnet deployment's addresses, real touches proven
on devnet, and how to deploy, host and monitor your own.

## Documentation

| Doc | What |
|---|---|
| [ROADMAP.md](docs/ROADMAP.md) | The product, its scope, what works today and what comes next |
| [PROTOCOL.md](docs/PROTOCOL.md) | The program, the quote wire format, the maker API and the keeper (normative) |
| [PRICING.md](docs/PRICING.md) | The pricing model and its golden vectors (normative) |
| [SECURITY.md](docs/SECURITY.md) | Threats, controls, trust assumptions and the review history |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, flows, deployment and failure modes |
| [OPERATIONS.md](docs/OPERATIONS.md) | Deploying, hosting and checking a deployment |
| [MAKERS.md](docs/MAKERS.md) | Running your own maker: keys, capital, policy, the trust model |
| [RESEARCH.md](docs/RESEARCH.md) | Verified external facts about Pyth, Anchor, Solana and Jupiter, with sources |
| [adr/](docs/adr/) | The design decisions |
| [AGENTS.md](AGENTS.md) | The rules for anyone, human or agent, changing the code |

## Contributing

Issues and pull requests are welcome; [CONTRIBUTING.md](CONTRIBUTING.md) explains the workflow and
the rules money-moving code is held to. Report vulnerabilities privately, as
[SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability) describes.

Much of this codebase, its specs and its tests were written with AI coding tools (Claude Code),
under the maintainer's direction. The specs, golden vectors and tests are the contract the
code is held to, whoever writes it.

## License

[MIT](LICENSE)
