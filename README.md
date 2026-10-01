# Kiss

![Kiss: set a kiss at your liquidation price](apps/web/app/opengraph-image.png)

**Set a kiss at your liquidation price.** Liquidation cover for Solana perps: a fully
collateralized contract that pays you if the price touches your trigger. Competing makers quote it,
and anyone can resolve it with a signed Pyth price.

**Try it in a minute** at [setakiss.vercel.app](https://setakiss.vercel.app), no extension needed:
Get covered → Connect wallet → Burner wallet → "Get test USDC" → "Watch one pay out" → Get signed
quotes → Buy. Then open your cover and watch: when Pyth's price touches the trigger, the keeper
posts the signed price and the buyer is paid in the same instruction, on screen.

> **Status, 1 Oct 2026: live at [setakiss.vercel.app](https://setakiss.vercel.app), on Solana
> devnet, hosted for $0.**
> - The program runs on devnet and settles in a test USDC mint; two makers and the keeper run on a
>   free VM. Connect a wallet (or use the burner), get test USDC from the faucet, and buy a cover:
>   a real Pyth touch is proven and paid within seconds ([Live on devnet](#live-on-devnet)).
> - Anyone can prove a touch afterwards from Pyth's signed history; verified on devnet.
> - Still ahead: extension wallets (Phantom, Solflare, Backpack) tested by hand.
>   [docs/STATUS.md](docs/STATUS.md) has the details.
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

## Live on devnet

| | |
|---|---|
| Web app | [setakiss.vercel.app](https://setakiss.vercel.app): Vercel's free tier; the burner wallet and the faucet work without an extension |
| Program | [`KissVNBhvRaKfTsdiSBuGGRF9TVq9bhaip4P64pMdzJ`](https://explorer.solana.com/address/KissVNBhvRaKfTsdiSBuGGRF9TVq9bhaip4P64pMdzJ?cluster=devnet), upgradeable, SBPF v2 |
| Upgrade authority and admin | `3bdgsL3Cipcq98aMWCw1c1G7W5KQ1yv4NfwieK8xb6CP` (can pause and tune new covers only; ADR 0012) |
| USDC | tUSDC, a test mint: [`DL1xgagZwvqrYQdtoDvs6Jikovk42ip6ZyoqReAciqRb`](https://explorer.solana.com/address/DL1xgagZwvqrYQdtoDvs6Jikovk42ip6ZyoqReAciqRb?cluster=devnet) (6 decimals) |
| Config | max payout 1,000 USDC · confidence limit 50 bps · start delay 3 s · grace 600 s |
| Makers | A `AejxpAk6bD1rVrucrNEqXykEfW4JKzaCfHzZkQrSW63E` (fixed σ) · B `2W1kGbnGyUiPKTKUKXFT3cYkxd1ZkLAMKDcoaTJHfYdp` (EWMA σ) |
| Keeper | `Ar3TePDennF7dJQ71ek9qeHu6JPFi7U7i5BpcTPsYyEa` (pays fees only) |
| Services (hosted, $0) | [maker A](https://92-4-67-109.sslip.io/maker-a/health) · [maker B](https://92-4-67-109.sslip.io/maker-b/health) · [keeper](https://92-4-67-109.sslip.io/keeper/health): `/health` of each, on a free VM behind Caddy (ADR 0016) |
| Deploy · initialize | [`ovrC9rog…`](https://explorer.solana.com/tx/ovrC9rogpZvxSsav4vsQPgH6mCuW2vcNhxm6GiQDP3ZqHmRsuAXh1xrKPYUecdHcaBfQUZqvNSGKeghQHwypJt5?cluster=devnet) · [`4KHvL4od…`](https://explorer.solana.com/tx/4KHvL4odjcCDaiDBD7RKv4rs6RxTqFWJCNWmATfwVewZXSrQBLkAa3gAabhfiojhkHss9b7H4Q2oERuXc31EoC3E?cluster=devnet) |
| A real touch, proven and paid | Cover [`6pEjfjdL…`](https://explorer.solana.com/address/6pEjfjdLE69RSzJCz72L1YKqaWU1F9VmY3iXK85AHc3E?cluster=devnet): Pyth SOL/USD $118.75 at 18:58:55 UTC on 30 Sep, above its $118.73 trigger; the keeper's proof [`3fFouT6G…`](https://explorer.solana.com/tx/3fFouT6GKYMuFhFSK74FqxR5jwUpFv9iMxwPe3cSaibFKDALSArpF9N1ABGu6AnqniXq1RJ9oRTVQZT7w81XdL1Y?cluster=devnet) used devnet's own Pyth push-feed account, no API key |
| A touch proven from Hermes | Cover [`F7pHf7jT…`](https://explorer.solana.com/address/F7pHf7jT3LDQ4qxgcdiMW5Qsz6cUDA5jrnFg6Hge4d7C?cluster=devnet): Pyth published $117.8843 at 20:31:26 UTC; the keeper posted that signed update and proved with it in [`4mpv61ws…`](https://explorer.solana.com/tx/4mpv61wsrcscuCR6ZNPRpeGKUFaTG9DVCp3KJVNbKKMhmaN5pr5qTddrqpAMC7ysCGGRZHG2P4qGk5noLpi3dgNq?cluster=devnet), on chain 4 s later |
| A touch proven from history | Cover [`DCKYB6h8…`](https://explorer.solana.com/address/DCKYB6h8fBDMwMDvxFCrobRpChWgwAoxh1qjaDMyXsVi?cluster=devnet): no keeper running; SOL printed $117.8635 at 20:55:06 UTC, and afterwards `node apps/keeper/src/cli.ts prove --cover DCKYB6h8… --at 1790802906` fetched that signed update from Pyth, posted it and proved it ([`4cub33yu…`](https://explorer.solana.com/tx/4cub33yujL42wA5dAcBmW3fsyXjQGA9HLTVpWYnXnRVY7HuwSfTpffVXp1aGsTghd9BPexbWSkztjDyQ2SFv7ia7?cluster=devnet)) |

Anyone can check a cover from a terminal: `node apps/keeper/src/cli.ts show --cover <address>`
(with `KISS_PROGRAM_ID` and `USDC_MINT` above), or open it in the app: a tripped cover shows the
signed price that paid it. With a Pyth API key, `cli.ts prove --cover <address> --at <unix>` proves
a touch from history, and `cli.ts post --at <unix>` posts any past update and reads it back.

## Run it locally

You need Node 24 and pnpm 11. For the program you also need Rust (the repository pins 1.89.0),
Solana CLI 3.1 (CI pins 3.1.14), anchor-cli 1.2.0 and Surfpool 1.2.1. No accounts, keys or tokens are
required.

```bash
pnpm install
pnpm check            # lint, typecheck, 130 TypeScript tests, program build and 94 Rust tests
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

On any test cluster the app offers a burner wallet (a throwaway key in the browser) and, where the
server holds the test mint's authority, a faucet, so the whole flow works without a browser
extension. `KISS_LOCAL_PRICE=walk pnpm dev:local` replaces the mirrored prices with a synthetic random
walk, for touching a trigger quickly.

## Operate a deployment

`pnpm ops` initializes and runs a real deployment. It reads `SOLANA_RPC_URL`, `KISS_PROGRAM_ID` and
`USDC_MINT`; the admin signs with `DEPLOYER_KEYPAIR` (the program's upgrade authority), a maker
with `MAKER_KEYPAIR`, the test mint's authority with `FAUCET_KEYPAIR`. On any cluster but a local
validator it only prints what it would do until you add `--yes`. The same functions set up every
`pnpm e2e:local` run. The devnet deployment above was made with exactly these steps:

```bash
pnpm program:build                                   # SBPF v2; never a bare `anchor build`
solana program deploy target/deploy/kiss.so --program-id target/deploy/kiss-keypair.json -u devnet
pnpm ops create-mint --yes                           # tUSDC; FAUCET_KEYPAIR is its authority
pnpm ops init --max-payout 1000 --yes                # fixes USDC_MINT forever; checks it first
pnpm ops mint 10000 --to <maker> --yes               # then, as that maker:
MAKER_KEYPAIR=.keys/maker-a.json pnpm ops deposit 10000 --yes
pnpm ops status                                      # Config, and vault = free + escrow (I1)
pnpm ops pause --yes                                 # stops new fills only; `resume` reopens them
pnpm e2e:devnet                                      # the M2 gate against the running services
```

Back up `target/deploy/kiss-keypair.json` outside the repository: a fresh clone doesn't have it,
and it is the only way to deploy the same program id to another cluster.

## Host it

$0 (ADR 0016): the makers and the keeper on a free VM with Docker and Caddy, the web app on Vercel's
free tier. From the repository root, with `.env` holding the deployment's values and the Pyth key,
and `.keys/` the service keys. Nothing secret is printed, committed or built into an image.

1. **The makers and the keeper, on the VM.** `SSH_KEY=~/.ssh/<key> deploy/vm/deploy.sh ubuntu@<ip>`
   ships the committed tree, writes each service's settings and key into a mode-600 env file on the
   VM, starts the three containers (`deploy/vm/compose.yml`, loopback ports only), adds one site
   block to the VM's Caddy (backed up, validated, reloaded gracefully) and checks every `/health`
   from outside. Its hostname is `<ip-with-dashes>.sslip.io` unless you pass one; run it again to
   deploy a new commit.
2. **The web app, on Vercel.** `vercel project add kiss`, then `vercel project update kiss
   --root-directory apps/web --node-version 24.x --framework nextjs --yes` and `vercel link --yes
   --project kiss` at the root; `deploy/vercel-env.sh https://<services host>` sets the production
   environment (the makers under that host; the Pyth key and the faucet's key as sensitive values);
   then `vercel deploy --prod`. `.vercelignore` keeps `.env`, `.keys/` and build output out of the
   upload.
3. **Check it.** `pnpm ops status` with `MAKER_URLS` and `KEEPER_URL` pointing at the hosted
   services, then the site itself.

Subscribing rather than polling, the three services fit within the public devnet RPC's limits; if
their logs show 429s, put a provider URL in `SOLANA_RPC_URL` (secret) and keep the browser's
`NEXT_PUBLIC_SOLANA_RPC_URL` key-free.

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
| `scripts/` | `pnpm ops` for a deployment, the local stack, `e2e:local`, `dev:local` and `e2e:devnet` |
| `Dockerfile`, `deploy/` | The services' image, their VM deployment and the web app's Vercel environment |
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
