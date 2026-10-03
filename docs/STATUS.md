# Status

Updated every session (`/status`). Newest first within each section. The SessionStart hook prints the
**Now** block into every new Claude Code session, so keep it short and true.

## Now

- **Milestone:** past the M4 gate's scope, toward M5 (3 Oct, session 7, the owner's brief: "go all
  out"). Live at https://setakiss.vercel.app with the services on the VM and the program upgraded on
  devnet (`2fC4HXT9…`, `close_cover`). New today: ETH/USD (Jupiter's third market); the keeper's
  sweep, so a touch it missed live is proven from Pyth's signed history (shown on devnet with the
  keeper stopped through two touches); `close_cover` and "Reclaim rent"; a closed cover's page read
  from its transactions; per-cover social cards; a cover as a Blink (Solana Action); the public
  ledger with priced-versus-touched bands; maker B pricing each horizon with the volatility it
  expects there; any wallet's Jupiter positions on the ticket (read-only); `pnpm smoke` (a real
  purchase on the live site, no dependency) and `pnpm ops arm`.
  Audit 5: eight findings fixed, the worst that extension wallets sent every transaction to mainnet
  since the relay (A5-8); also the relay's scans, maker B's pricing, the keeper's /health key leak,
  and a retry storm and leaked rent in the keeper's live path.
- **Next (the owner):** push `main` (O-9, about 30 commits since `2be18d1`). By hand: buy a cover with
  Phantom (M4 row 4). Confirm the Pyth key lasts until 23 Oct (the sweep and the stream need it).
  Review the README's AI disclosure (O-10). Record the videos (O-11) with `pnpm ops arm` for a live
  touch. The hackathon: registration, the submission.
- **Waiting on the owner:** the push (O-9), O-5, O-10, O-11; O-8 if a mainnet canary is wanted.
- **Last session:** 3 Oct, session 7: the work above, deployed (Vercel, the VM, the devnet program),
  `pnpm check`, `e2e:local` and the live smoke green; pushed: nothing.

## Owner checklist

Things only Arth can do. An agent that needs one stops and asks with the exact steps.

| # | Needed by | What | State |
|---|---|---|---|
| O-1 | T-04 | Pyth Terminal account and API key (free trial) → `PYTH_API_KEY` in `.env`. Confirm the trial lasts until 23 Oct, or approve Starter at $500 a month for one month. | Done: key provided 1 Oct, working for latest, history and the stream. Still to confirm: it lasts until 23 Oct |
| O-2 | T-04, T-16 | About 6 devnet SOL to the deployer (`solana address`) via faucet.solana.com with GitHub sign-in | Done: 9.9955 SOL on `3bdgsL3C…xb6CP` (27 Sep); ~6.4 SOL left after the deploy (1.98) and funding the makers, keeper, faucet and e2e buyer (1 Oct) |
| O-3 | T-16 | Devnet USDC from faucet.circle.com for the makers and a buyer, or approve a tUSDC test mint | Done: tUSDC with an in-app faucet, the owner's choice (1 Oct); mint `DL1xgagZwvqrYQdtoDvs6Jikovk42ip6ZyoqReAciqRb` |
| O-4 | M3 gate, demo | A small real Jupiter Perps SOL long on mainnet (5–10x, $10–20 collateral). Optional; the owner's own money. | Open |
| O-5 | ~2 Oct | Register on hackathons.solana.com; share the rules text and any bounties when they're published | Open |
| O-6 | T-25 | Approve the design direction | Done: "The Depth Ladder", chosen in chat (27 Sep) |
| O-7 | T-32 | Hosting: $0 (owner, 1 Oct): the owner's free Oracle VM for the services, Vercel's free tier for the web app | Done 1 Oct: services on the VM (ADR 0016); the web app at https://setakiss.vercel.app (Vercel project `kiss`, scope `init-0ne`) |
| O-8 | T-33 | Mainnet canary go or no-go (about 2.5 SOL of rent plus about 20 USDC) | Open |
| O-9 | T-22, T-34 | Create the GitHub repository (public at submission) and approve pushes | Repo exists (private; `main` at `b583e5d`). Pushes wait for a yes; the local `main` is 20 commits past `2be18d1` (3 Oct) |
| O-10 | T-34 | Review the README's AI disclosure table | Open |
| O-11 | T-35 | Record the videos, or approve the agent's narration | Open |
| O-12 | After judging | Move the upgrade authority to a hardware wallet or Squads v4 with a timelock | Open |
| O-13 | T-30 | Approve `@playwright/test` and `axe-core` as dev dependencies for the smoke and axe checks | Not needed: axe without a dependency (2 Oct), and the smoke test is `pnpm smoke`, headless Chrome over the DevTools protocol with node's WebSocket (3 Oct) |
| O-15 | Judging | A devnet RPC endpoint for the browser: the public devnet RPC throttled one tester's browser completely (2 Oct) | Done 2 Oct: the owner's Helius devnet key, as `SOLANA_RPC_URL` (sensitive) on Vercel behind the `/api/rpc` relay; it never reaches a browser |
| O-14 | Before any other cluster | Back up the program keypair outside the repository | Done 1 Oct with the owner's leave: `~/.config/solana/kiss-backup-20261001/` holds the program keypair and every `.keys/` key (addresses checked) |

## Gates

A gate is a stop point. Fill in the table, then stop for the owner's go or no-go.

### M0 gate: the spike (target 28 Sep)

| Check | State | Result |
|---|---|---|
| A live update posted and read at `Full` by our program on devnet (or Surfpool) | Done | 1 Oct: `cli.ts post --latest` read back at `Full` (posts `2KacyUCz…`, `2fmyGhwR…`); the keeper's Hermes proof `4mpv61ws…` posted SOL/USD $117.8843 and `prove_touch` accepted it in the same transaction (e2e run 7) |
| A historical update (≥ 30 min old) posted and read at `Full` | Done | 1 Oct: published 60 minutes earlier, fetched by timestamp, posted and read at `Full` (`5DT2j3m2…`, `389YX9Gq…`) |
| One receiver flavour end to end; crates and npm resolve with Anchor 1.2 (ADR 0008) | Done | `pro-compatible` end to end; ADR 0008 accepted with the exact versions |
| The Pyth API key works for the stream and for history; rate limits noted | Done | Latest, by-timestamp and the stream (about one event a second); no throttling seen with three streams and occasional requests; the key's expiry is unconfirmed (O-1) |
| Cost (lamports, transactions, compute units) and latency (tick → confirmed) per proof | Done | Hermes proof: 3 transactions (86,635 + 23,698 + 42,615 CU), ~48,000 lamports, no rent kept; ~4 s from Pyth's publish to the proof on chain, 5.8 s to confirmed. A push-feed proof: 1 transaction, `prove_touch` 18,795 CU |
| RESEARCH.md §8 questions 1–10 answered | Done | All but the Benchmarks base URL (not needed: Hermes serves by timestamp) and the key's expiry |

### M1 gate: the program (target 30 Sep)

| Check | State | Result |
|---|---|---|
| Every PROTOCOL.md §4 test green | Done | `cargo test -p kiss`: 11 unit, 83 LiteSVM (27 Sep, `56280f7`) |
| The invariant test green: ≥ 10,000 steps, ≥ 50 seeds | Done | 64 seeds × 200 steps = 12,800 in the suite; a 128,000-step run also green |
| Audit #1 findings fixed or ticketed | Done | Audit 1 below: no program findings; the open items are ticketed (T-37, T-38) |
| Deployed and initialized on devnet; program id recorded | Done | `KissVNBhvRaKfTsdiSBuGGRF9TVq9bhaip4P64pMdzJ` (1 Oct; the `KissHwgk…` keypair was lost with a re-clone, nothing had been deployed there). Deploy `ovrC9rog…`, initialize `4KHvL4od…` (devnet values), tUSDC `DL1xgag…`, makers funded 10,000 each |

### M2 gate: the services (target 1 Oct)

| Check | State | Result |
|---|---|---|
| `pnpm e2e:devnet` green twice in a row: a real touch paid, an expiry credited, the invariant checked on-chain after every step | Done | 1 Oct, runs 5 and 6 green in a row: each a real Pyth touch on devnet proven by the keyless keeper and paid exactly (Up at $118.0147, cover `6Wt8QVDm…`; Down at $117.6288, cover `95AYh8s3…`), an expiring cover settled (`FdHx8MLd…`, `D19VzM7B…`), I1 exact after every step. Earlier: run 1 `too_close` (fixed: spot read per quote), run 2 green, run 3 killed by an RPC 429 (a web3.js bug, `9f03b93`), run 4 failed only its own payout check, which ignored run 3's leftovers (`ec9d171`). Runs 7 and 8, with the keeper on Hermes (the hosted configuration): green in a row (Down at $117.8843 posted and proven ~4 s after Pyth published it; Up at $117.8968). Seven market touches proven on devnet in all, and an eighth from history with the CLI |
| Transaction signatures recorded here | Done | Run 5 fills `3okPyF2J…`, `4XkiHr6G…`, `49jcSdMN…`; run 6 fills `m5b33bPm…`, `5P2uxeVU…`, `3rffs2Vx…`; each tripped cover's page shows its proof transaction. Run 2: proof `3fFouT6G…` (cover `6pEjfjdL…`) |

### M3 gate: positions (target 2 Oct)

| Check | State | Result |
|---|---|---|
| Liquidation price within 0.5% of Jupiter's UI (O-4), or an exact match to the reference on fixtures | Done | Fixture parity: two live mainnet positions match an independent Python implementation to the micro-dollar (`0a4ebb8`) |

### M4 gate: the web app and feature freeze (4 Oct, 23:59 UTC)

| Check | State | Result |
|---|---|---|
| Wallet connect → armed cover in under 60 s on devnet | Done (burner) | 3 Oct, `pnpm smoke` on the live site from a fresh profile: ticket, burner, faucet, two signed offers, armed 10.1 s after page load (SOL, 1440 px) and 9.3 s (BTC, 390 px), read back from chain, no console errors or failed requests. 1 Oct: the same by hand. Extension wallets untested (row 4) |
| A real touch shows its proof card | Done | A market touch on devnet (cover `6pEjfjdL…`, Pyth $118.75 at 18:58:55 UTC, 30 Sep) proven by the keeper shows its proof card: Full, the price-update account, the proof transaction |
| Usable at 375 px; axe clean on key pages | Done | 2 Oct, after the redesign: axe-core 4.10.2 (WCAG 2.0/2.1 A and AA, best practices) reports zero violations on /, /cover, /covers, /makers, /how and a cover's page at 1440 and 390 px (`ead3e7c`); no horizontal overflow and the same content edges as the header on every page at 1440, 1100 and 390 px; every page clean under the production CSP; WCAG contrast computed for every text and surface pair of the new palette (Ink 3 4.61:1 at worst, white on the button red 4.74:1) |
| Ed25519 → `fill_quote` adjacency survives Phantom, Solflare and Backpack | — | Not tested: no extension wallets in the agent's browser. Until A5-8 (3 Oct) they would have sent on mainnet; they now send on devnet |

### M5 gate: ship (8 Oct, 12:00 UTC)

| Check | State | Result |
|---|---|---|
| Audit #2 clean | Done for the code as of 3 Oct | Audit 5 below: every finding fixed and deployed; nothing open above Low |
| Live URL works in a fresh browser; services healthy | Done | 2 Oct, the redesign on https://setakiss.vercel.app in fresh browser profiles: the intro, the landing page's 5 RPC calls all 200 through the relay, a burner wallet, the faucet, two signed quotes, "Cover armed" ~4 s after Buy (cover `ChbFMvCU…`); an earlier live cover (`9u2ANxcu…`) tripped at $117.507 5m 47s into its window and was paid. 1 Oct: the same in a fresh profile; the hosted makers and keeper healthy, `pnpm ops status` green against them |
| Videos cut and uploaded | — | |
| Submitted | — | |

## Backlog

Ordered by dependency. Each item is one or a few commits, each green. **Verify** is the acceptance
check. Agent: `program` = program-engineer, `offchain` = offchain-engineer, `web` = web-engineer,
`research` = researcher, `lead` = the main session.

| ID | M | Work | Depends | Agent | Verify | State |
|---|---|---|---|---|---|---|
| T-01 | M0 | Toolchain: `avm install 1.2.0 && avm use 1.2.0`; record the versions in RESEARCH.md §1 | — | lead | `anchor --version` is 1.2.0; the table updated | done · anchor-cli 1.2.0 |
| T-02 | M0 | Workspace: root `package.json` scripts (AGENTS.md → Commands), `pnpm-workspace.yaml`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `Anchor.toml`, Cargo workspace (release `overflow-checks = true`), `programs/pyth-spike` | T-01 | lead | `pnpm check` runs; `anchor build` builds the spike | done · `7a2031e`, `0ff3e40` |
| T-03 | M0 | `pyth-spike`: one instruction running PROTOCOL.md §4.6 checks 3–7 on a `PriceUpdateV2` and logging the result; LiteSVM tests with synthetic updates (`Full` passes, `Partial` fails, window edges) | T-02 | program | `cargo test` green; the fixture helper reusable in M1 | skipped · `prove_touch`'s LiteSVM tests cover checks 3–7 with synthetic `Full`/`Partial` updates |
| T-04 | M0 | `spike/post-proof.ts`: post a live and a ≥ 30-minute-old update on devnet (and Surfpool) and call the spike; measure cost and latency | T-03, O-1, O-2 | offchain | Signatures, `Full`, `publish_time` and measurements recorded in RESEARCH.md §8 | done · as `cli.ts post` (`288e644`); RESEARCH §8 |
| T-05 | M0 | Accept ADR 0008: flavour, exact versions, measurements | T-04 | lead | ADR 0008 says Accepted; lockfiles match it | done · `1e27199` |
| T-06 | M0 | **M0 gate**: fill the table, report, stop | T-01…T-05 | lead | Owner's go or no-go | done · every row met on devnet (1 Oct) |
| T-07 | M1 | `programs/kiss` skeleton: constants, state in exact field order, errors, the quote codec, the Ed25519 parser as pure functions | T-06 | program | Unit tests: golden message decodes to §6.4 fields; golden Ed25519 data parses; each malformed header, index, offset and length rejected; account sizes (`8 + INIT_SPACE`) are 125, 49 and 189 bytes | done · `7a2031e` |
| T-08 | M1 | `initialize` (upgrade-authority gate) and `update_config`; a LiteSVM harness with `ProgramData` | T-07 | program | PROTOCOL.md §4.1–4.2 tests | done · `52ba704` |
| T-09 | M1 | `maker_deposit` and `maker_withdraw` | T-08 | program | §4.3–4.4 tests | done · `52ba704` |
| T-10 | M1 | `fill_quote` | T-09 | program | Every §4.5 test, including offset redirection and replay | done · `52ba704` |
| T-11 | M1 | `prove_touch` | T-10 | program | Every §4.6 test, including window edges, grace edge and the batch of 3 | done · `52ba704` |
| T-12 | M1 | `settle_expired` | T-11 | program | §4.7 tests; the time partition | done · `52ba704` |
| T-13 | M1 | The invariant property test, I1–I6 | T-12 | program | ≥ 10,000 steps over ≥ 50 seeds, green | done · `730a436`, `e6c7d1c` |
| T-14 | M1 | Delete `programs/pyth-spike`; move the fixture helper into the kiss tests | T-11 | program | The workspace builds; all tests green | n/a · no spike program was created |
| T-15 | M1 | `/audit` #1 on the program; one commit per fix | T-13 | lead | Findings table in Audits; none open above Low without a ticket | done · Audit 1 (lead session) |
| T-16 | M1 | Devnet deploy (owner approves) and `initialize` with the devnet defaults; decide Circle USDC or tUSDC; record the program id in `.env.example`, README and here | T-15, O-2, O-3 | lead | `solana program show`; Config read back; **M1 gate** | done · 1 Oct: `KissVNBh…`, tUSDC, `pnpm ops status` I1 exact |
| T-17 | M2 | `packages/pricing`: touch probability, ask, premium, delta, EWMA, liquidation readout | T-06 | offchain | PRICING.md golden vectors at the stated tolerances; fast-check properties | done · `0ff3e40` |
| T-18 | M2 | `packages/sdk`: IDL copy script, PDAs, `encodeQuote`/`decodeQuote`, the Ed25519 instruction builder, builders for all 7 instructions, account fetchers with `memcmp` | T-12 | offchain | Golden vector round trip; the builder's Ed25519 data matches the golden sha256; offsets match §3 | done · `2548dc8` |
| T-19 | M2 | `apps/maker`: `/health`, `/quote`, Hermes prices, the policy, `node:crypto` signing, rate limit, CORS, JSON logs; runs as A (fixed) and B (EWMA) | T-17, T-18 | offchain | Unit tests (validation, each refusal, the signature verifies, the message decodes to the request); a local quote decodes in the SDK | done · `fa36d17`, `e174bf6` |
| T-20 | M2 | `apps/keeper`: watch, stream, prove (batching, idempotent ATA create), settle, `/health`, and the CLI `prove --cover --at [--dry-run]` | T-18 | offchain | Unit tests for trigger selection; exercised by T-21 | done · `2a80f38`; the Hermes path is unverified live (O-1) |
| T-21 | M2 | `scripts/`: `init-config`, `fund-maker`, `arm-demo`, `e2e-devnet` | T-16, T-19, T-20 | offchain | **M2 gate**: `pnpm e2e:devnet` green twice; signatures recorded | done · `pnpm ops` (init, create-mint, mint, deposit, withdraw, pause, status) and `pnpm e2e:devnet`, which also arms the demo pair (±0.1%, 10 min) that `arm-demo` was for; green on devnet (1 Oct) |
| T-22 | M2 | CI (GitHub Actions): lint, typecheck, Vitest, program tests, gitleaks over the full history, `pnpm audit`; actions pinned by SHA | T-17, O-9 | lead | A green run on GitHub | partial · `56280f7`. Pushed runs failed in the program job (anchor-cli needs rustc ≥ 1.91; the Solana 3.1.15 installer 404s silently); fixed in the CI commit of 30 Sep, green run pending a push |
| T-23 | M3 | `packages/jupiter`: 9 position PDAs, `Position`/`Custody` decode (IDL vendored with attribution), liquidation price, mainnet fixtures | T-06 | offchain | Fixture tests; `BPS_POWER`/`RATE_POWER` and the `Pricing` layout verified from the IDL (RESEARCH.md §4) | done · `0a4ebb8` |
| T-24 | M3 | Liquidation readout: Jupiter + pricing, with the trigger buffer | T-17, T-23 | offchain | **M3 gate** (O-4, or fixture parity) | done · fixture parity; the ticket's position mode puts the trigger 0.5% before liquidation |
| T-25 | M4 | Design direction with the impeccable skill: tokens, key screens, the proof card; owner approval | O-6 | web | Owner approves | done · O-6; `apps/web/DESIGN.md` (`455be9e`) |
| T-26 | M4 | `apps/web` shell: Next.js 16, CSS tokens, wallet-adapter, network badges, env validation, `/api/pyth/*` and `/api/positions`, CSP | T-18, T-25 | web | Builds; route handlers keep secrets server-side (grep the client bundle) | done · `7314ffe`; no server-only env name in the client bundle |
| T-27 | M4 | Cover ticket: position or manual → trigger (buffer) → window → payout → probability table → quote race (decode, compare, TTL) → buy | T-19, T-24, T-26 | web | A buy on devnet from the UI in under 60 s | done locally · `4170756`, `1cd7978` |
| T-28 | M4 | My covers and cover detail: price-versus-trigger chart, window shading, proof card, live status | T-20, T-26 | web | A demo touch shows up with its proof card | done locally · `033cabb` |
| T-29 | M4 | Makers page (balances, exposure, delta and hedge as display) and the how-it-works page | T-26 | web | Numbers match the SDK and pricing outputs | done · `7af6209`, `7314ffe` |
| T-30 | M4 | Playwright smoke and axe (no wallet), 375 px; manual wallet adjacency check (ADR 0007) | T-27…T-29 | web | **M4 gate**; feature freeze | partial · axe clean (2 Oct); `pnpm smoke` buys through the live site (`e51964a`, `98bd1a7`); extension wallets untested |
| T-31 | M5 | `/audit` #2 across everything; one commit per fix | T-30 | lead | Audits table clean | done · Audit 5 (3 Oct); re-run after any further program change |
| T-32 | M5 | Hosting: web on Vercel; makers and keeper on the free VM (ADR 0016); secrets; health checks; alive until 23 Oct | O-7, T-30 | lead | The live URL and health endpoints green from outside | done · 1 Oct: https://setakiss.vercel.app (production build; Pyth and faucet keys as sensitive values) and the services at `https://92-4-67-109.sslip.io/{maker-a,maker-b,keeper}/health`, all green from outside; e2e run 10 green against them |
| T-33 | M5 | Mainnet canary: deploy, `initialize` with `max_payout` 10 USDC, one real cover | O-8, T-31 | lead | Mainnet signatures recorded | todo |
| T-34 | M5 | README final (why Solana, verify a proof yourself, ids, links, AI disclosure, disclosures); consolidate the docs | T-31, O-10 | lead | Owner read-through | partial · README current as of 3 Oct (`8e4f134`); the owner's read-through and the disclosure review (O-10) remain |
| T-35 | M5 | Pitch (≤ 3:00) and technical (≤ 5:00) videos per DEMO.md | T-32, O-11 | lead | Uploaded; links work logged out | todo |
| T-36 | M5 | Submit by 8 Oct 12:00 UTC; the keep-alive plan | T-34, T-35 | lead | **M5 gate** | todo |
| T-37 | M5 | Throttle `/api/positions` before a public deploy (A1-4): per-client limit behind the host's trusted proxy header, plus a global cap on in-flight mainnet reads | T-32 | web | A spray of random wallets gets 429 while one wallet's polling still works | done · `d143a69`: 45 concurrent wallets → 8 upstream reads, 37 × 429; one wallet polling → 200 |
| T-38 | M2 | Makers refuse to quote while the cluster clock lags this machine's by more than the start delay (A1-3); spec first (PRICING.md §4, PROTOCOL.md §8) | T-19 | offchain | A maker test with the cluster clock behind refuses with the new reason | done · `09cbfba`, `b041996` (the delay is read from the Config) |
| T-39 | M5 | The keeper learns of a new cover only on its next poll (`KEEPER_POLL_MS`, 5 s). With push-feed proofs, a touch in a cover's first seconds that doesn't last until then is missed (Hermes and the CLI can still prove it later). Subscribe to program-account changes, or poll armed covers faster | T-20 | offchain | A cover filled and touched within one poll interval is proven | done · the keeper subscribes to new Cover accounts; with its poll slowed to 120 s, a cover touched 4 s after its fill was proven 0.5 s after the touch (the previous keeper: not within 20 s) |
| T-41 | M4 | The redesign (owner's brief, 2 Oct): a landing page, the lips mark and loader, one frame and page head for every page, the cover desk with equal panels, window tiles, quotes and the purchase in the ticket, a 10-minute window and "Watch one pay out", the wallet dialog and menu, the social card; DESIGN.md rewritten | T-27…T-29 | lead | A cover bought through the new UI on devnet trips and shows its proof live | done · `21af482`…`d59039b`; cover `4D1XQaFK…` bought from the ticket (fill `4T6e8u8Q…`), touched at $117.89 9m 13s into its 10-minute window, proven by the keeper 3 s after Pyth published (`3f8ZKQ2c…`), its page turned to "Touched" while watched. Live site: cover `9u2ANxcu…` bought from the ticket, tripped at $117.507 5m 47s in; cover `ChbFMvCU…` armed ~4 s after Buy through the relay |
| T-40 | S | Covers are never closed (ADR 0006), so the Makers page's all-covers read and the keeper's armed-cover scan grow with history. Fine at hackathon scale; revisit with S-5 (closing covers) or S-6 (an indexer) | — | offchain | — | partial · buyers can close settled covers (T-46); the keeper's scan is of armed covers only |
| T-42 | M4 | ETH/USD, the third market Jupiter Perps trades: SDK feeds, makers, keeper, web; ETH positions coverable | T-27 | lead | e2e:local with three feeds; an ETH quote from the hosted makers | done · `76e2020`; maker A quotes ETH on the VM; an ETH Blink POST built a fill |
| T-43 | M5 | The keeper's sweep: per cover, the seconds not checked live, re-checked from Benchmarks and proven from there; `cli.ts prove --scan`; backoff and rent cleanup on failed proofs | T-20 | lead | A touch while the keeper is down is proven when it starts | done · `1617754`; on devnet `6fNh6aX3…` and `FFEMKDWN…` touched at 16:39 with the keeper stopped, proven from history at 16:52 (`2MrSbmFF…`, `54pBedsr…`) |
| T-44 | S | A cover as a Blink (S-3): /actions.json, /api/actions/cover (GET, POST, icon) | T-27 | lead | The POST's transaction simulates clean on devnet | done · `1e25386`, `e94d2a7`; dial.to itself is paused (503), so not rendered there |
| T-45 | M4 | The public ledger: every cover, totals, priced-versus-touched bands | T-29 | lead | Numbers match a chain read | done · `436afb6` |
| T-46 | S | Close settled covers and refund the rent (S-5, ADR 0017); a closed cover's page from its transactions | T-12 | lead | LiteSVM and invariant tests; a close on devnet for exactly the rent | done · `0a01b68`, `15babeb`; upgrade `2fC4HXT9…`; close `5xTQgxXV…` |
| T-47 | M4 | Per-cover social cards and titles | T-28 | lead | The card renders for tripped and armed covers | done · `6c60940`, `e680194` |
| T-48 | M5 | `pnpm ops arm`: a demo pair to watch resolve | T-21 | lead | Arms on devnet | done · `0334e2f` |
| T-49 | M4 | Read any wallet's Jupiter positions on the ticket (form or `?wallet=`), read-only; the cover still bought by the connected wallet | T-27 | lead | A public mainnet position fills the ticket | done · `830f635`; a real 28x SOL long, liquidation $115.50, on the live API |

**Stretch, only after the M4 gate:** S-1 Phoenix positions (Hawkeye) · S-2 auto-rescue into Phoenix
margin (Rise CPI) · ~~S-3 a Blink for a cover~~ (T-44) · S-4 a two-tick or TWAP trip rule · ~~S-5
closing covers to refund rent~~ (T-46) · S-6 events and an indexer · S-7 a pooled maker vault.

**Cut order when behind:** T-33 → T-22 → T-29's makers page (keep how-it-works) → maker B's EWMA
(both makers run fixed σ at different values) → `Up` covers → T-23 (manual trigger entry only).
**Never cut** the proof of touch, the RFQ fill, full collateral, the invariant test, the live URL or
the videos.

## Audits

### Audit 5: 3 Oct, 2be18d1..HEAD and everything it touched

Run by the lead session across the program, the SDK, the makers, the keeper, the web app's server
routes and the live services, while building on them; every fix verified on devnet or the live
site. The program's seven original instructions were re-read: no findings. The new `close_cover`
was mutation-tested (removing either guard fails a test) and added to the invariant test (848
closes over 128,000 steps, I1–I6 after each).

| ID | Severity | Area | Finding | Fix commit | State |
|---|---|---|---|---|---|
| A5-8 | High | web | Extension wallets (Phantom, Solflare, Backpack) sign and send on the chain wallet-adapter derives from the connection's URL, mainnet unless it names devnet. Since the relay (2 Oct) the URL was `…/api/rpc`, so every buy, proof, settlement or reclaim from an extension wallet went to mainnet and failed; only the burner, which sends through our connection, was tested | `468cb4d`: the relay at `/api/rpc/<cluster>`, the app on `/api/rpc/devnet`; a test reproduces wallet-standard's mapping | fixed; still to try by hand with Phantom (M4 row 4) |
| A5-1 | Medium | web | The `/api/rpc` relay passed `getProgramAccounts` with any params to the owner's keyed RPC: one request naming SPL Token makes the provider scan gigabytes on that key, and a script could exhaust its quota and blank every page | `76146bb`: scans of the Kiss program only; the global cap 80 → 40 a second | fixed |
| A5-2 | Medium | maker | Maker B priced every horizon with one-minute EWMA volatility: after a quiet afternoon it sat at its 20% floor and sold 24 h of SOL 5% under spot for 0.04 per 10 of payout against the model's 1.57, contradicting the honest-pricing claim and underpricing tail risk 40× | `eaefc9b`: σ over the horizon, reverting to the long-run σ (PRICING.md §5) | fixed |
| A5-3 | Medium | keeper | The public `/health` returned `lastError.message` unredacted; network errors can quote a keyed RPC URL (A3-2), so a DNS failure on a provider URL would publish its key | `a6224d4` | fixed |
| A5-4 | Medium | keeper | A cover whose proof kept failing (a frozen USDC account, empty fees) was retried on every ~400 ms Hermes tick, and each failed Hermes attempt left the posted price-update and encoded-VAA accounts open with the keeper's rent: a slow drain of the fee wallet | `1617754`: backoff from 5 s to 10 minutes; the closes sent after a failure | fixed |
| A5-5 | Low | keeper | A touch the keeper didn't see live (a restart, a dropped stream, a proof that failed then reverted, a cover heard of on the next poll) was lost unless someone proved it within grace | `1617754`: the sweep (PROTOCOL.md §9) | fixed |
| A5-6 | Low | web | The ticket linked "Open as a Blink" to dial.to, which answers 503 DEPLOYMENT_PAUSED | `e94d2a7` | fixed |
| A5-7 | Low | web | A re-exported `revalidate` passed the dev server and failed `next build` on Vercel | `e680194` | fixed |

Checked and fine: the Blink POST builds the same fill as the ticket from verified signed bytes only,
throttled per client and globally, and checks the premium and rent are affordable before returning
a transaction; the closed-cover rebuild never shows the grace or confidence limit it can't know;
`close_cover` pays only `cover.buyer`, needs its signature, and only past the deadline, after which
the old quote can't fill (a LiteSVM test with `valid_until` 30 days past the window); gitleaks clean
over the history; `pnpm audit --prod` clean against the assessed list; no server-only env name in
the client bundle.

### Audit 4: 2 Oct, the redesign and the live site

Run by the lead session while redesigning the web app and driving it in headless Chrome, locally
and on the live site, including from a browser the public devnet RPC was throttling.

| ID | Severity | Area | Finding | Fix commit | State |
|---|---|---|---|---|---|
| A4-1 | High | web | A fill that landed could be reported as failed. web3.js's `confirmTransaction` waits on a WebSocket subscription; with the socket throttled it waited out the blockhash and threw "block height exceeded". On the live site a buyer's fill (`25UvxkMC…`) finalized Ok while the ticket said "Not bought". Prove and settle had the same path | `dea53c5`: confirm by polling the signature's status over HTTP (`confirmSignature`), which looks once more after expiry; the app opens no WebSocket | fixed |
| A4-2 | Medium | web | A failed read said an account was missing: a cover's page "No cover at …" beside a raw JSON-RPC body, and the ticket "Kiss isn't live on devnet yet" on a throttled Config read | `ba99e88`: errors worded by `readableError`; "unreachable" kept apart from "missing" | fixed |
| A4-3 | Medium | web | With a Pyth key the price route read Hermes only; a refusal (10 requests per 10 s per IP, a serverless host's IPs shared) left every page without a live price | `5964da5`: fall back to the keyless push feeds | fixed |
| A4-4 | Medium | web | Every visitor's reads went to the public devnet RPC, and web3.js retried each 429 five times, deepening the throttling; the landing page fired four `getProgramAccounts` at once. A throttled browser saw 25 calls in 9 s, all 429 | `b75328c` (no client retry on polled reads; one shared read per page), `d13145f` (the `/api/rpc` relay to the owner's Helius key, method allowlist, shared reads, per-client limit) | fixed |
| A4-5 | Low | web | A failed poll waited its full interval (a minute for the Config) before retrying, leaving "Get signed quotes" disabled without a word | `de06afc` | fixed |
| A4-6 | Low | web | A near-zero maker delta read "hedge ~$0.000000"; bars animated `width` (layout on every frame) | `12f621a`, `423e206` | fixed |

Checked and fine: the relay passes no method the app doesn't send (`requestAirdrop` and batches
refused, tested), shares reads but never a transaction, and keeps the key out of every response
and log; link terms (`/cover?...`) only prefill the ticket, so the buyer still sees the signed
premium and the payout before signing; the faucet uses the server's RPC; gitleaks clean over the
history; no server-only name in the client bundle.

### Audit 3: 1 Oct, ce83bb3..10a3eef, the day's changes and the live devnet run

Run by the lead session over its own diff (the faucet, the burner wallet, the prove panel, the SDK
key and log helpers, the keeper's subscriptions and refresh, the scripts, the image), and over what
running on devnet showed. No program changes beyond the id; `cargo test` green under it.

| ID | Severity | Area | Finding | Fix commit | State |
|---|---|---|---|---|---|
| A3-1 | Medium | keeper | web3.js 1.99's `confirmTransaction` checks the status in a detached promise with no catch: one throttled RPC answer is an unhandled rejection, and Node exits. The keeper confirms every proof that way (a devnet e2e run died of it) | `9f03b93` | fixed |
| A3-2 | Medium | services | node-fetch's network errors quote the request URL, and a provider's RPC URL carries its key: a DNS or connection failure logged the key | `cb92049` | fixed |
| A3-3 | Medium | ops | Two makers and the keeper polling the public devnet RPC drew hundreds of 429s in minutes, and would exhaust a free provider tier over the judging weeks | `606f48a` | fixed; hosting still needs a provider RPC (O-7) |
| A3-4 | Low | web | A spray of fresh addresses could drain the faucet's SOL float in minutes | `10a3eef` | fixed: bounded, and the float is the ceiling |
| A3-5 | Low | keeper | `refresh()` cleared covers the subscription had announced when the node answering the poll lagged | `a23b149` | fixed |
| A3-6 | Low | sdk | `readKeypair` appended `JSON.parse`'s message, which V8 fills with part of the input: a malformed keypair file could reach an error message | `9ad3ef5` | fixed |
| A3-8 | Medium | ops | `vercel` run from the repository root uploads the directory, and nothing kept `.env`, `.keys/` or `apps/web/.env.local` out | `7fa4c86` | fixed: `.vercelignore` |
| A3-7 | Low | web | A build without `NEXT_PUBLIC_SOLANA_CLUSTER` is devnet: a mainnet build that forgot it would label itself devnet and offer the burner wallet (the faucet checks the genesis hash, the burner can't) | — | open: set it for any mainnet build (T-33) |

Checked and fine: the faucet's guards (mainnet build, genesis hash, mint authority, top-up rule,
limits); the prove panel sends only `prove_touch`, which pays `cover.buyer` whoever proves; the
burner is never offered in a mainnet build; no key enters the image; gitleaks clean.

### Audit 2: 29 Sep, 419cc2e..7686de6, all

Run by the lead session, which read every component end to end (program, SDK, maker, keeper, web
app, scripts) and then drove the web app in headless Chrome against `pnpm dev:local`. No program
findings: the seven instructions, the Ed25519 parser and the quote codec match PROTOCOL.md, and
`cargo test` is green (11 unit, 83 LiteSVM, the invariant test).

| ID | Severity | Area | Finding | Fix commit | State |
|---|---|---|---|---|---|
| A2-1 | High | keeper | A proof transaction fails as a whole if one instruction fails. When a batch held a cover someone else had already proven, the `NotArmed` failure made the keeper forget every cover in the batch, so tripped covers could miss the tick that tripped them and their buyers the payout | `c59b306` | fixed |
| A2-2 | Medium | keeper | `/health` went 503 whenever no *new* publish time had arrived for a minute. Devnet's feeds move every ~5 min, so a hosted keeper would be restarted in a loop. Separately, a proof landing between the solvency check's reads looked like insolvency | `7979855` | fixed |
| A2-3 | Medium | maker | With `MAKER_TRUST_PROXY`, the rate limiter keyed on the client-written first `X-Forwarded-For` entry (bypass by rotation), and past 10,000 clients cleared every bucket | `86fd43a` | fixed |
| A2-4 | Medium | maker | The start delay came from an env copy of the Config's. Lowered on chain, the window and clock-lag checks would drift from `fill_quote`'s | `b041996` | fixed |
| A2-5 | Medium | web | A build whose `NEXT_PUBLIC_USDC_MINT` differs from the Config's (it silently falls back to Circle's devnet mint) rejected every offer or failed every fill with no explanation | `4f6e0fa` | fixed |
| A2-6 | Low | web | The Makers page drew `≥` whenever the vault didn't equal what it owes, including when it read short | `4f6e0fa` | fixed |
| A2-7 | Low | web | Settle ignored a failed confirmation and reported success | `4f6e0fa` | fixed |
| A2-8 | Low | ops | Nothing outside the throwaway local stack could initialize, fund, pause or inspect a deployment; the keeper's alarm pointed at a tool that didn't exist | `7686de6` | fixed |
| A2-9 | Medium | keeper | A new cover was watched only from the next poll (5 s): with push-feed proofs, a brief touch in a cover's first seconds went unproven | see T-39 | fixed |

Checked and fine: the time partition of `prove_touch` and `settle_expired`; `verifyQuote` and the
buy flow (only signed bytes are shown or filled); the CSP and the dev-only faucet and wallet; no
server-only name in the client bundle's sources; A1-3 and A1-4 are closed (T-38, T-37).

### Audit 1: 27 Sep, 562af45..7ae8ae0, all

Run by the lead session. The `security-auditor` subagent was not used: the owner hadn't asked for
subagents this session. It read the whole money path: the seven instructions, the Ed25519 parser,
the quote codec, the SDK's `verifyQuote`, the keeper's proof path and the web app's server routes.
Items 1, 2 and 5 were found and fixed during the web work; the audit confirmed the fixes.

| ID | Severity | Area | Finding | Fix commit | State |
|---|---|---|---|---|---|
| A1-1 | Medium | web | Offers were rendered inside the trigger rung, so clicking Buy or Ask again also picked the rung and moved the trigger. Quote answers arriving after the terms changed were still shown, beside terms they weren't signed for. A buyer could see one trigger and buy another | `4170756` | fixed |
| A1-2 | Medium | maker | `valid_until` and the window checks used the machine clock; the program uses the cluster's. On Surfpool (5 s ahead) quotes lived ~5 s; on a real cluster, validity would move with its drift | `e174bf6` | fixed |
| A1-3 | Medium | protocol | If the cluster clock lags real time by more than the start delay, a price published before the fill lands inside the window (past-posting against the maker) | `7ae8ae0` documents it; `09cbfba` | fixed (T-38) |
| A1-4 | Medium | web | `/api/positions` isn't throttled: spraying wallet addresses spends the server's mainnet RPC quota | `d143a69` | fixed (T-37) |
| A1-5 | Low | web | The API routes returned upstream error messages, which could carry a keyed RPC URL | `7314ffe` | fixed |
| A1-6 | Low | keeper | Keyless proofs can miss a touch that lasts a single push-feed update (5 s on mainnet, ~320 s on devnet). PROTOCOL.md §9 already says so; Hermes closes it | — | open · O-1 |

Checked and fine:
- **`fill_quote`.** Terms come only from the Ed25519 instruction at current − 1: exactly one
  signature, all three indices `0xFFFF`, bounds-checked offsets, a 229-byte message. Domain,
  program, mint, maker (signer and account), nonce and buyer are all bound. The cover PDA's `init`
  blocks replay. A CPI caller gains nothing, since the quote binds the buyer signer. I1 holds: vault
  +premium, free −(payout − premium), escrow +payout.
- **`prove_touch`.** It checks `Full`, feed, exponent, window, confidence, direction and the
  deadline. The payout can only go to a USDC account whose authority is `cover.buyer`. The owner
  check pins the `pro-compatible` receiver.
- **`settle_expired`.** It credits only `cover.maker`'s PDA, and `≤`/`>` on the same deadline makes
  prove and settle disjoint.
- **Withdraw and admin.** `maker_withdraw` needs the maker's authority and free balance.
  `update_config` needs the admin and tunes new covers only.
- **`verifyQuote`.** It decodes the signed bytes (length, domain, direction byte), verifies against
  `quote.maker`, and matches every term to the request. The UI shows only the signed premium.
- **Keeper.** It recreates a missing buyer USDC account, idempotently, before proving.
- **Web.** No server-only env name reaches the client bundle. The CSP uses a per-request nonce, a
  `connect-src` allowlist and `frame-ancestors 'none'`. The faucet answers 404 unless the app points
  at localnet over loopback, and the dev wallet exists only on localnet.
- **Supply chain and secrets.** gitleaks is clean over 35 commits and the working tree. `pnpm
  audit` finds 4 advisories, all assessed unreachable (SECURITY.md S26).

## Corrections

When a document turns out to be wrong, fix it in the same commit and add a row.

| Date | Doc and section | Was | Now | Evidence |
|---|---|---|---|---|
| 3 Oct | PROTOCOL.md §3.4, §4.8, §5, §10; ADR 0006 → 0017 | Covers are never closed; the PDA is the replay protection forever | The buyer closes a settled cover past `window_end + grace` and takes the rent back (`close_cover`, error 6032 `CoverArmed`); the invariant test closes covers too | ADR 0017; the old quote can't fill after `window_end` (`WindowTooShort`), tested with `valid_until` 30 days past the window |
| 3 Oct | PROTOCOL.md §9, SECURITY.md (liveness) | The keeper proves only from ticks it sees live | With a Pyth key it also re-checks, from Benchmarks, every second of a window it didn't check live; `/health` has `sweep.backlogSecs` and `lastProof.origin`; `cli.ts prove --scan` | Devnet, 3 Oct: two touches during a keeper outage proven from history |
| 3 Oct | RESEARCH.md §2, Benchmarks | Base URL after the upgrade unconfirmed (verify) | `https://benchmarks.pyth.network` with the Hermes key; one postable update a second; ≥ 7 days of history | Live requests, 3 Oct |
| 3 Oct | PRICING.md §5, maker B | Maker B priced every horizon with the clamped EWMA of one-minute returns | Maker B prices a cover of `T` seconds with σ_T, the EWMA reverting to its fixed σ at the EWMA's own memory (500 minutes): a 10-minute cover on recent volatility, a day mostly and a week almost entirely on the long run. Golden vectors from the appendix script | After a quiet afternoon (3 Oct) maker B sat at its 20% floor and quoted 24 h of SOL 5% under spot at 0.04 USDC per 10 of payout, against maker A's 1.57 and the model's 13.5% |
| 3 Oct | apps/web/PRODUCT.md, PRICING.md §5, RESEARCH.md §2 | Feeds SOL/USD and BTC/USD; ETH/USD "likely, not in MVP"; ETH positions shown as "isn't covered yet" | SOL/USD, ETH/USD and BTC/USD, the three markets Jupiter Perps trades; maker A's ETH σ 0.60 (`MAKER_VOL_ETH`) | The ETH/USD push feeds read at `Full`, exponent −8, on devnet and mainnet (3 Oct); the program is feed-agnostic, so no program change |
| 3 Oct | SECURITY.md S26 | Assessed advisories: toml 3, uuid 8, stream-json 1 | Also braces 3 (`GHSA-vfj7-8cjw-p6xm`), Metro's globber via the React Native CLI under the Solana mobile wallet adapter. No patch. Kiss never runs that CLI | CI run 37127757739 failed `pnpm audit --prod` on that one high; `pnpm why braces --prod` shows only the Metro path |
| 3 Oct | apps/web/DESIGN.md → The intro | The intro plays once per session, skipped when the server sees the `kiss-intro` cookie | Every full page load plays the lipstick splash and docks the wordmark in the header. In-app navigation does not replay it. Still none under reduced motion | The owner asked for the splash even though the same drawing is the loader (3 Oct) |
| 2 Oct | apps/web/DESIGN.md | "The Depth Ladder": flat surfaces with no cards or shadows, a daylight theme, offers posted inside the ladder, pages at 760–1320 px | "The Kiss on the Ladder": one 1240 px frame, cards with a soft lift, dark only, the lips mark and loader, Bricolage Grotesque for display, quotes and the purchase in the ticket | The owner's brief (2 Oct): a landing page, a lips logo and loader, aligned columns, the same margins on every page; the code is the redesign of `21af482`…`d59039b` |
| 2 Oct | BRIEF.md §1, apps/web/PRODUCT.md | Windows of one hour to seven days; the ticket is the first screen | Ten minutes to seven days (an event print, or a cover to watch resolve); the landing page is the first screen, its instrument opening the ticket | The makers quote 60 s to 30 days (PRICING.md §4); `c293d6e` |
| 1 Oct | PRICING.md §5, maker B's EWMA | λ = 0.94 on one-minute returns: an 11-minute half-life | λ = 0.998: a 5.8-hour half-life; the λ 0.94 vectors kept as the recursion check, new ones at 0.998 (from the appendix script) | On the live site maker B quoted 0.03 USDC per 10 of payout at σ 30% after a quiet night, maker A 1.57 at σ 65%, for the same 24-hour cover |
| 1 Oct | PROTOCOL.md §9, health | No fee balance on the keeper's `/health` | `feeBalanceSol`; a warning below 0.05 SOL, 503 below 0.01 SOL | `a23b149`; the keeper spent 0.000027 SOL on its first devnet proof and settlements |
| 1 Oct | PROTOCOL.md §9, `.env.example` | The keeper polled the push feeds every 1 s; makers polled mainnet every 1 s and read the chain in three calls | Both subscribe to the push-feed accounts and poll only as a fallback (keeper 10 s, makers 5 s); makers read Config, Maker and Clock in one call | Two makers and a keeper on the public devnet RPC drew hundreds of `429 Connection rate limits exceeded` in minutes (1 Oct) |
| 30 Sep | `.github/workflows/ci.yml`, program job | Solana 3.1.15; anchor-cli built with the repo's rustc 1.89 | Solana 3.1.14 (3.1.15 was never tagged); anchor-cli built with its own rustc 1.98.0; a failed installer download now fails the step | Runs `36327250497`, `36612163678`: `cargo-platform@0.3.3 requires rustc 1.91`, and `curl: (22) … 404` for v3.1.15 |
| 29 Sep | PROTOCOL.md §9, SECURITY.md operational checks | 503 if no tick for a minute; insolvent on one short read; failed batches dropped | Ages of the last price read and chain cycle; a shortfall must repeat; failed batches retried one by one | A2-1, A2-2; keeper unit tests |
| 29 Sep | PROTOCOL.md §8 | The limiter "reads `X-Forwarded-For`" | It keys on the last entry, the one the proxy appended; idle clients evicted | A2-3; a spoofing test that fails on the old code |
| 29 Sep | PRICING.md §4, PROTOCOL.md §8, SECURITY.md | Clock-lag refusal "proposed, not built"; the start delay a fixed 3 s | `clock_lag` refusal and `clockLagSecs` on `/health`; the delay read from the Config | T-38; maker tests |
| 27 Sep | RESEARCH.md §2, push feeds | "55 seconds heartbeat / 0.5% deviation … too coarse" | Mainnet pro-compatible feeds update every 5 s, legacy ~53 s, devnet both ~320 s; makers and the web price keylessly from mainnet | 20 s and 3 min samples of the feed accounts (RESEARCH §2 table) |
| 27 Sep | PRICING.md §4, PROTOCOL.md §8 | Stale above 5 s; seven refusal reasons | Stale above `MAKER_MAX_PRICE_AGE_SECS` (10 s); `insufficient_capital` added | A live maker on the push feeds saw ages of ~1–7 s; without the capital check a quote's fill fails on chain |
| 27 Sep | PROTOCOL.md §4 | `InterfaceAccount<Mint>`, `Interface<TokenInterface>` | Classic SPL Token only (ADR 0014) | Token-2022 transfer fees break I1; a permanent delegate could drain the vault |
| 27 Sep | ADR 0011 | Transactions built with `@anchor-lang/core` | The SDK encodes them itself, pinned to the IDL by tests (ADR 0015) | 41 SDK tests incl. IDL conformance |
| 27 Sep | Product name; PROTOCOL.md §2, §6.1, §6.4 + App. A | Tripwire; `QUOTE_DOMAIN` = `TRIPWIRE_QUOTE_1` | Kiss; `QUOTE_DOMAIN` = `KISS_QUOTE_00001` | Golden vectors regenerated from the App. A script with the same seeds (`verifies true`) |
| 27 Sep | PROTOCOL.md §6.2, PRICING.md §4 | `valid_until` = now + TTL, windows from "now" (the maker used its machine clock) | `valid_until` and windows by the cluster's `Clock` (an offset refreshed every 5 s); price age stays on the machine clock | On Surfpool the chain ran 5 s ahead, so 10 s quotes lived ~5 s and expired in the browser before a click; maker tests pin both clocks |

## Session log

| Date | Session | What happened |
|---|---|---|
| 3 Oct | 7 | Owner's brief: "go all out": find everything left, add what should be there, audit deeply, commit by commit. Read the whole codebase first (program, SDK, makers, keeper, web), then built and deployed: ETH/USD everywhere; per-cover social cards (`next/og`, the design system's TTFs); a cover as a Solana Action (Blink) with a live-chance icon, its POST simulating clean on devnet; the public ledger (totals, priced-versus-touched bands, every cover); the keeper's sweep from Pyth Benchmarks (host verified live), proven on devnet by stopping the hosted keeper through two real touches and watching the new one prove both from history; maker B pricing each horizon with mean-reverting volatility; `close_cover` (ADR 0017, spec first, LiteSVM and mutation tests, the invariant test) upgraded on devnet and used for exactly the rent; "Reclaim rent" and closed covers read from their transactions; `pnpm ops arm` and `pnpm smoke` (a real purchase on the live site in ~10 s). Audit 5: seven findings, all fixed. Measured a full Jupiter Perps position scan (517k long accounts, 5,036 open, ~30 s and ~100 MB) and dropped a live liquidation radar as too heavy for a request. Found dial.to paused. Topped up the faucet (+4 SOL) and the keeper (+1 SOL) on devnet from the deployer. `pnpm check` (157 TypeScript, 101 Rust) and `e2e:local` green. Deployed to Vercel and the VM; not pushed. |
| 2 Oct | 6 | Owner's brief: make the logo and the loader signature pieces of the identity, commit by commit. Studied the mark in a scratch specimen (12 to 420 px, 1x and 2x, the header, the ladder, on red and on light) and redrew it: one silhouette with crisp tips where the lips meet, a deeper cupid's bow, a fuller lower lip, the parted line cut out as a lens that closes before the tips, the upper lip a shade deeper (black at 12% over any colour), and a small cut below size 40 so the line reads at 14 px; the wordmark's mark 28 → 30. Favicon, Apple icon, social card and burner icon redrawn from the same paths. The loader puts lipstick on: a liner over the lips unlit in Rung Strong (a dot on the bow at 0, a nib that breathes while a step waits, draw-and-let-go while waiting), then the colour swipes on and the lips kiss, finishing from wherever the liner stood (`@starting-style` when it arrives done). The intro draws the wordmark at 3.2× and docks it in the header, each part scaled onto its twin, the word pinned to the header's optical size (it landed 6% narrow at its own); a click or key skips; without JavaScript it fades. The logo kisses on hover. Found and fixed: the intro played on every page load (a constant imported from a 'use client' module is a client reference on the server). Checked frame by frame in headless Chrome (paused animations; screencasts at 1440 and 390 px; reduced motion; no JavaScript) and in two real devnet buys with the burner (asking, 20/45/75%, armed; neither demo cover touched in its 10 minutes, so the "Touched" banner's kiss was checked only as a loader that arrives done); `pnpm check` and `build:web` green. Deployed to Vercel production and checked live: the intro once, the new icons, no console errors. Not pushed. |
| 2 Oct | 5 | Owner's brief: co-founder mode, UI and UX first, a landing page, a lips logo and loader, equal columns on the cover page, the same margins on every page; commit by commit. Read the whole web app, captured every page in headless Chrome (a CDP driver in the scratchpad), then rebuilt the visual world: tokens and type (Bricolage Grotesque, a lipstick red with AA checked numerically), the mark, the loader (a progress contour, the intro, route loading), one frame, the landing page with a live risk instrument and the latest real proof, the cover desk (equal panels, window tiles, quotes and the purchase in the ticket, link terms), every other page on PageHead and cards, the wallet dialog and account menu, a social card. Fixed on the way: bars animating width, a near-zero delta shown as a hedge, the price route losing its price when Hermes refuses. Added a 10-minute window and "Watch one pay out"; a cover bought that way tripped and paid on screen. DESIGN.md rewritten. Then deployed to Vercel production (the owner's leave: "ignore the rules, do what's right"), verified from fresh profiles, found and fixed Audit 4 (the worst: a landed fill reported as failed), axe clean everywhere, a money-flow figure on How it works, and the owner's Helius key behind a server-side relay. Not pushed. |
| 1 Oct | 4 | Owner's brief: own the product, commit by commit, don't push. Deployed to devnet with the owner's yes: the `KissHwgk…` keypair was gone with a re-clone, so a new vanity id `KissVNBh…`; tUSDC with an in-app faucet (O-3); makers and keeper run against it. Added the burner wallet, "prove it yourself" in the browser, the makers' settled result and latest covers, the collateral payout, `pnpm ops create-mint` and `mint`, `pnpm e2e:devnet` (green with a real keyless touch), RPC-frugal services, the image and Fly configs. Audit 3: a web3.js confirmation bug that could crash the keeper, keyed RPC URLs in logs. Browser checks in headless Chrome over the DevTools protocol. Then, with the owner's Pyth key: M0's live and historical posts at `Full`, ADR 0008 accepted, the keeper and makers on Hermes, e2e run 7 green with a Hermes proof, a touch proven from history with `cli.ts prove --at`, the production build checked on devnet (strict CSP, the faucet's inline key), keys backed up, one-command Fly and Vercel scripts. Then, $0 hosting (owner): the Fly configs removed; the makers and keeper deployed to the owner's Oracle VM with Docker Compose behind its existing Caddy (one appended site block, validated; the VM's other sites untouched), checked from outside and with a browser rehearsal of the Vercel setup. Then the web app on Vercel (project `kiss`, https://setakiss.vercel.app), checked in a fresh browser with real CORS and at 375 px; maker B's EWMA fixed after the live site showed it quoting 50× under maker A (λ 0.94 on minutes, an 11-minute memory); e2e run 10 green against the hosted services. Nothing pushed. |
| 29 Sep | 3 | Owner's brief: take the repo to the strongest MVP. Read every component, then ran the full check and `e2e:local` as a baseline (green). Decided against rewrites: the spec-first build holds. Audit 2 fixed nine defects (the worst: a failed keeper batch, or a touch before the keeper's next poll, could cost tripped buyers their proof), built T-37, T-38 and T-39, and added `pnpm ops` for running a real deployment, exercised by `e2e:local`. Checked the web app in headless Chrome, including the buy flow. Nothing deployed, pushed or funded. |
| 27 Sep | 0 | Idea chosen. The strategy report is outside the repo, in `../discuss/reports/`, and calls it AIRBAG; renamed Tripwire because the owner already has a project called Airbag. Repository set up: brief, research, protocol and pricing specs with golden vectors, ADRs 0001–0013, architecture, security, demo plan, this backlog, and the agent configuration (AGENTS.md, CLAUDE.md, `.claude/`). No product code. |
| 27 Sep | 2 | The build, M1 to M4, on a local validator. Program: Anchor 1.2, SBPF v2; 11 unit, 83 LiteSVM and the invariant test. Packages: pricing (40 tests), sdk (41) and jupiter (6, with live parity). Services: maker (15) and keeper (4) on keyless push feeds; `e2e:local` and `dev:local` on Surfpool. Web app: Next.js 16 with the Depth Ladder design, checked in a browser (mouse and keyboard buys, the proof card, 375 px, contrast). CI and Audit 1. Fixed along the way: the keeper's and the maker's clocks, the offers bubbling into the ladder, stale quote answers, echoed upstream errors, and AA contrast on the trigger wash. Nothing deployed, pushed or funded. The spike (T-03 to T-05) is skipped or blocked, pending O-1. |
| 27 Sep | 1 | Rename: repository `tripwire/` → `kiss/`; brand Tripwire → Kiss everywhere, including `programs/kiss`, `KISS_*` env vars and the `KissError` type; `QUOTE_DOMAIN` → `KISS_QUOTE_00001` with §6.4 golden vectors regenerated from the Appendix A script (same seeds, `verifies true`). No product code exists yet, so the rename touches docs and config only. |
