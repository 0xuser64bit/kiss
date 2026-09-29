# Kiss

**Set a kiss at your liquidation price.** Liquidation cover for Solana perps: a fully
collateralized contract that pays you if the price touches your trigger. Competing makers quote it,
and anyone can resolve it with a signed Pyth price.

> **Status, 27 Sep 2026: built and tested on a local validator; not deployed anywhere.**
> - The program, the SDK, two makers, the keeper and the web app work end to end on an offline
>   Surfpool validator, with real mainnet prices and positions.
> - Devnet and mainnet deploys, the Pyth API path (historical proofs) and real browser wallets are
>   still ahead; [docs/STATUS.md](docs/STATUS.md) has the details.
>
> Built for the Solana Foundation Perps and Prediction Markets hackathon, and meant to outlive it.

## How it works

1. **Connect a wallet.** Kiss finds your Jupiter Perps positions and shows your liquidation price,
   and the chance the price touches it in the next hour, day, three days and week.
2. **Choose the cover.** Pick a trigger (by default just before your liquidation price), a window and a
   payout.
3. **Buy the best quote.** Two or more makers quote a premium over signed RFQ. You buy the best one in
   one transaction, and the whole payout is escrowed on-chain at that moment.
4. **If the price touches your trigger during the window,** anyone (our keeper, you, a stranger) can
   post the signed Pyth price update. The program checks it and pays you in the same instruction.
5. **If it doesn't,** the maker gets the escrow back after a short grace period.

There's no pool, no liquidation engine and no insurance fund. Nothing can go into bad debt, because
every payout is funded before the cover exists.

## Why Solana

- **Pyth's pull oracle.** A signed price update from any moment in the window can be verified
  on-chain. So a touch is a proof: not a committee vote, not one exchange's candle.
- **The Ed25519 precompile and instruction introspection.** A maker's off-chain quote is verified
  on-chain and filled atomically: RFQ with competing makers, settled fully on-chain.
- **Sub-cent transactions.** Every trader gets a contract with their own trigger, not a shared market
  with a few fixed strikes.
- **The positions are already here.** Jupiter Perps accounts are public, so Kiss reads your
  liquidation price straight from chain.

## Run it locally

You need Node 24 and pnpm 11. For the program you also need Rust (the repository pins 1.89.0),
Solana CLI 3.1.15, anchor-cli 1.2.0 and Surfpool 1.2.1. No accounts, keys or tokens are required.

```bash
pnpm install
pnpm check            # lint, typecheck, 118 TypeScript tests, program build and 94 Rust tests
pnpm e2e:local        # the whole system on an offline validator, checked step by step
```

`pnpm e2e:local` deploys the real program to Surfpool and starts both makers and the keeper from
their production entry points. A buyer then races the two makers' signed quotes and buys a cover. A
price touch follows, which the keeper proves and pays, then an expiry, which the keeper settles.
Solvency is checked to the unit after every step.

To use the web app against the same kind of stack:

```bash
pnpm dev:local        # validator, makers and keeper; prices mirrored from mainnet every 2 s
pnpm dev:web          # then open http://localhost:3000
```

On a local validator the app offers a throwaway keypair wallet and a faucet (2 SOL and 1,000 test
USDC), so the whole flow works without a browser extension. `KISS_LOCAL_PRICE=walk pnpm dev:local`
replaces the mirrored prices with a synthetic random walk, for touching a trigger quickly.

## Operate a deployment

`pnpm ops` initializes and runs a real deployment. It reads `SOLANA_RPC_URL`, `KISS_PROGRAM_ID` and
`USDC_MINT`; the admin signs with `DEPLOYER_KEYPAIR` (the program's upgrade authority), a maker
with `MAKER_KEYPAIR`. On any cluster but a local validator it only prints what it would do until
you add `--yes`. The same functions set up every `pnpm e2e:local` run.

```bash
pnpm program:build                                   # SBPF v2; never a bare `anchor build`
solana program deploy target/deploy/kiss.so --program-id target/deploy/kiss-keypair.json -u devnet
pnpm ops init --max-payout 1000 --yes                # fixes USDC_MINT forever; checks it first
MAKER_KEYPAIR=.keys/maker-a.json pnpm ops deposit 250 --yes
pnpm ops status                                      # Config, and vault = free + escrow (I1)
pnpm ops pause --yes                                 # stops new fills only; `resume` reopens them
```

## What's here

| Path | What |
|---|---|
| [docs/BRIEF.md](docs/BRIEF.md) | The product, scope, milestones and hackathon constraints |
| [docs/PROTOCOL.md](docs/PROTOCOL.md) | The program, the quote format and the maker API (normative) |
| [docs/PRICING.md](docs/PRICING.md) | Touch-probability math and golden vectors |
| [docs/SECURITY.md](docs/SECURITY.md) | Threats, controls and the tests that prove them |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, flows, deployment, failure modes |
| [docs/RESEARCH.md](docs/RESEARCH.md) | Verified external facts, with sources |
| [docs/adr/](docs/adr/) | Design decisions |
| [docs/STATUS.md](docs/STATUS.md) | Backlog, gates and progress |
| [docs/DEMO.md](docs/DEMO.md) | The demo script and submission checklist |
| `programs/kiss` | The Anchor program and its LiteSVM tests, including the invariant test |
| `packages/` | `pricing` (the model), `sdk` (quote codec, instructions, accounts), `jupiter` (positions) |
| `apps/` | `maker` (the RFQ server), `keeper` (proofs and settlement), `web` (the Next.js app) |
| `scripts/` | The local stack, `e2e:local` and `dev:local` |
| [AGENTS.md](AGENTS.md) | How coding agents work in this repository |

## AI disclosure

This project is built with AI coding tools. What was made by whom:

| Part | Written by | Reviewed by the owner |
|---|---|---|
| The idea and the choice to build it | Owner (Arth), from an AI-assisted strategy review | n/a |
| Research, specs, ADRs and all documentation in `docs/` | Claude Code (Anthropic, Claude Opus 5.5) | Pending |
| Agent configuration (`AGENTS.md`, `CLAUDE.md`, `.claude/`) | Claude Code (Anthropic, Claude Opus 5.5) | Pending |
| The program, packages, services, web app, tests and CI | Claude Code (Anthropic, Claude Opus 5.5) | Pending |
| The web app's design direction ("The Depth Ladder") | Owner's choice among directions Claude Code proposed | Chosen in chat, 27 Sep |

Commits carry no co-author trailer (the owner's convention, carried over from Airbag), so this table is
the disclosure of record. It's updated as the owner reviews each part.

## License

[MIT](LICENSE)
