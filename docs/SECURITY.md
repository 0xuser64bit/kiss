# Security

What Kiss protects, how, and what it can't promise. Report a vulnerability privately to the
owner, not in a public issue.

The design decisions behind these controls are in [adr/](adr/); the rules they enforce are in
[PROTOCOL.md](PROTOCOL.md).

## What an attacker would want

USDC in the vault: makers' free balances and every armed cover's escrowed payout. Next after that, a
maker's authority key, which signs quotes and moves that maker's balance.

## Trust assumptions

- **The Solana runtime** and the Ed25519 precompile.
- **Pyth Core.** A 3-of-5 router quorum signs prices. A signed but wrong price trips covers wrongly.
  We filter on confidence; we don't second-guess the aggregate.
- **The program's upgrade authority** can replace the code. That's the largest trust assumption, and
  its custody is below.
- **Circle, USDC's issuer,** can freeze any USDC token account, the vault included. That is the cost of
  settling in USDC at all.
- **Not trusted with funds.** The keeper and the makers can't touch anyone else's money. The keeper
  can't redirect a payout; a maker can only lose its own balance.

## Controls

The test IDs refer to backlog items in [STATUS.md](STATUS.md).

| ID | Threat | Control | Where | Test |
|---|---|---|---|---|
| S1 | Forged or altered quote | The Ed25519 precompile verifies; the program reads the verified bytes and binds the public key to `quote.maker` and the maker account | `fill_quote`, `ed25519.rs` | T-10: other signer, altered byte, corrupted signature |
| S2 | Offset redirection (precompile verifies bytes in another instruction) | All three instruction-index fields must be `0xFFFF`; offsets bounds-checked; key and message read from this instruction | `ed25519.rs` | T-07 unit, T-10 integration |
| S3 | Quote replay | Cover PDA from (maker, nonce); covers never closed | `fill_quote` | T-10 |
| S4 | A copier front-runs the buyer's fill | `quote.buyer == signer` | `fill_quote` | T-10 |
| S5 | Replay across deployments or clusters | `domain`, `program_id` and `usdc_mint` are in the signed bytes | `quote.rs` | T-10 |
| S6 | Buying after the price already touched | `window_start` = fill time + start delay; proofs need `publish_time ≥ window_start`; 10 s quote TTL; maker-safe pricing from now | `fill_quote`, `prove_touch`, `apps/maker` | T-11 boundaries |
| S7 | A fake price account | `Account<PriceUpdateV2>` owner check against the ADR 0008 receiver | `prove_touch` | T-11 |
| S8 | A partially verified update | Require `VerificationLevel::Full` | `prove_touch` | T-11 |
| S9 | A stale or out-of-window proof | `publish_time` within the window; `ProofTooLate` after grace | `prove_touch` | T-11 |
| S10 | An outlier tick | `conf × 10,000 ≤ max_conf_bps × price`, with the limit copied in at fill | `prove_touch` | T-11 |
| S11 | Feed or exponent games | Exact equality with the cover's `feed_id` and `expo` | `prove_touch` | T-11 |
| S12 | Payout redirected | `buyer_usdc` authority = `cover.buyer`, mint = `config.usdc_mint` | `prove_touch` | T-11 |
| S13 | Double payout or double settlement | The status machine plus the time partition | `prove_touch`, `settle_expired` | T-12, T-13 |
| S14 | Maker default | Full collateral at fill | `fill_quote` | T-13 invariant I1 |
| S15 | A maker's balance taken by others | Withdraw needs the maker's authority; settlement credits only `cover.maker`'s PDA | `maker_withdraw`, `settle_expired` | T-09, T-12 |
| S16 | Admin rug | No instruction lets the admin move funds; config changes skip existing covers; pause blocks fills only | All | T-08 |
| S17 | Initialization front-run | `initialize` requires the upgrade authority | `initialize` | T-08 |
| S18 | Arithmetic overflow | Checked math; u128 for the confidence product | All | Unit and property tests |
| S19 | Account substitution (vault, mint, token program, PDAs) | `address`, `seeds`, `has_one`, `token::*` constraints; typed accounts | All | T-09 to T-12 |
| S20 | A secret leaks (Pyth key, RPC key, keypairs) | Server side only; never `NEXT_PUBLIC_*`; logs redact; gitleaks before every push | `apps/*`, CI | `/audit` greps; gitleaks |
| S21 | A maker's hot key is compromised | The attacker can sell mispriced covers from that maker's balance, bounded by its deposits. Keep hot balances small; rotate by withdrawing and redepositing under a new key | Operations | — |
| S22 | Quote abuse (free option, spam) | 10 s TTL, minimum distance, per-IP rate limit, maximum payout per quote, body limit | `apps/maker` | T-19 |
| S23 | Upgrade-authority compromise (Drift, Apr 2026: durable-nonce pre-signing) | Hardware wallet or Squads v4 with a timelock after the hackathon; never pre-sign, never blind-sign, no durable nonces | Operations | — |
| S24 | Supply chain | Exact pins and lockfiles; pnpm install scripts denied unless approved; `pnpm audit` and gitleaks in CI | Repo | CI (T-22) |
| S25 | A Token-2022 mint (transfer fee breaks solvency; permanent delegate drains the vault; transfer hook runs foreign code) | Classic SPL Token only: `Account<Mint>`, `Account<TokenAccount>`, `Program<Token>` (ADR 0014) | All | T-08: a non-SPL-Token mint fails `initialize` |
| S26 | A known advisory in a transitive dependency | `pnpm audit --prod` fails CI on any advisory not yet assessed. Assessed ones are listed by GHSA ID in `pnpm-workspace.yaml`, each with why it can't be reached here: toml 3 via Anchor 0.29 in the keeper parses no untrusted input; uuid 8 and stream-json 1 sit in web3.js's JSON-RPC client; braces 3 sits in Metro's file map, reached only through the React Native CLI that the Solana mobile wallet adapter pulls in, which Kiss never runs | Repo | CI |
| S27 | The server's keyed mainnet RPC quota spent by a spray of wallet addresses to `/api/positions` | A 5 s cache per wallet; each uncached read takes a per-client token (only behind a proxy that appends `X-Forwarded-For`, `WEB_TRUST_PROXY=true`), a global token (burst 30, 5 a second) and one of 8 in-flight slots, or gets 429 | `apps/web` | `apps/web/test/throttle.test.ts` |
| S28 | The test faucet abused: a spray of wallets drains its SOL float, or it runs where money is real | Off unless the server holds `FAUCET_KEYPAIR`; off in a mainnet build, and sends only to a cluster whose genesis hash is devnet's, or a validator on the same machine; hands out nothing unless its key is the deployment mint's authority; tops a wallet up only while it holds under half a grant; per client two grants per 10 minutes (behind a trusted proxy), globally a burst of 5 then one per 30 s. Its key holds only a test mint's authority and a small SOL float, which is the ceiling on what a spray of fresh wallets can take; `FAUCET_SOL=0` stops SOL grants | `apps/web` | `apps/web/test/faucet.test.ts` |

## Key custody

| Key | Controls | Held | Rotation |
|---|---|---|---|
| Program upgrade authority | Replacing the program | Devnet: `~/.config/solana/id.json`. After the hackathon: hardware wallet or Squads | Transfer authority to the multisig |
| Program keypair (`target/deploy/kiss-keypair.json`) | The program address | Gitignored; backed up at `~/.config/solana/kiss-backup-20261001/` (a fresh clone lost the first one) | Can't be rotated: the address is permanent |
| `Config.admin` | Pause and parameters | Same key as the upgrade authority in the MVP | No admin rotation in the MVP |
| Maker A and B authorities | Their free balances and their quote signatures | `.keys/maker-{a,b}.json` locally; Fly secrets when hosted | Withdraw, new key, redeposit |
| Keeper | Transaction fees only | `.keys/keeper.json`; Fly secret | Any time; holds no funds but fees |
| Faucet (the tUSDC mint authority) | Minting test USDC; the faucet's small SOL float | `.keys/faucet.json`; Vercel secret; backed up with the others | Can't be rotated: the mint is fixed at `initialize`, so losing this key ends test USDC for the deployment |
| Pyth API key | Price data | `.env`; Vercel and Fly secrets | Pyth Terminal |
| RPC provider keys | RPC access | Server-side env only | Provider dashboard |

## What Kiss can't promise

- **Basis.** The perp venue liquidates on its own oracle and mark; Jupiter's primary oracle is Edge
  by Chaos Labs. A Pyth trigger can miss a venue liquidation, or trip without one. The default 0.5%
  trigger buffer narrows the gap and the UI says so; it doesn't close it.
- **Liveness.** If nobody posts a proof by `window_end + grace`, the cover expires even though the
  price touched. Our keeper proves from every Pyth price it sees and anyone can prove too (the CLI,
  or the cover's page); the grace period is 10 minutes by default. Keyless, it sees only the
  cluster's sponsored push feed: every ~5 s on mainnet but ~5 minutes on devnet, where a briefer
  touch can go unproven. With a Pyth API key it sees every Hermes tick, and its sweep re-checks
  from Pyth's signed history every second it didn't check live (a restart, a dropped stream, a
  proof that failed to land), so only a keeper down for the whole grace period, or Pyth's history
  being unavailable, can still lose a touch. Anyone can find and prove a touch from history with
  `cli.ts prove --scan`.
- **Tick granularity.** Only published Pyth aggregate ticks count. An exchange wick between ticks
  doesn't.
- **One tick is enough.** A single signed tick can trip a cover. Pyth's aggregation and our
  confidence filter narrow this; a two-tick or TWAP rule is v2.
- **A frozen buyer USDC account** can't be paid, and the cover then expires to the maker.
- **Cluster clock lag.** A window opens at the fill's `Clock` time plus the start delay (3 s), but
  Pyth stamps prices in real time. If the cluster's clock lags real time by more than the start
  delay, a price published just before the fill lands inside the window. A buyer who saw it could
  then buy a cover that is already touched. The maker carries that risk, so the start delay must
  exceed the cluster's lag. Makers (every 5 s) and the keeper (every cycle) track the cluster
  clock's offset from their own, and a maker refuses to quote (`clock_lag`) and reports 503 on
  `/health` while the lag exceeds the start delay. The offset is measured over RPC, so it carries
  about a second of noise.
- **Pyth signer rotation.** Updates signed by a rotated-out router set stop verifying after its TTL.
  The keeper posts in real time, so this only affects late historical proofs.
- **Legal status.** A cover is a fully collateralized binary contract, not insurance. After the
  hackathon it may need geographic restrictions. The UI says "cover", never "insurance".
- **Upgrades.** Until the upgrade authority moves to a multisig or is burned, the owner can change the
  program.

## Operational checks

- **Invariant monitor.** After every keeper cycle, confirm `vault.amount ≥ Σ Maker.free + Σ armed
  payouts` from a fresh read. The reads aren't atomic, so only a shortfall seen in two consecutive
  cycles counts. If it ever does, the keeper logs `insolvent` and answers 503 on `/health`, and the
  owner pauses fills (`pnpm ops pause --yes`). It can only fail if the program is wrong.
- **Before each push:** `gitleaks git . --redact`.
- **Before the M1 and M5 gates:** `/audit`.
