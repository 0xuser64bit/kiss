# Status

Updated every session (`/status`). Newest first within each section. The SessionStart hook prints the
**Now** block into every new Claude Code session, so keep it short and true.

## Now

- **Milestone:** M0, the spike. Not started.
- **Next:** T-01 (toolchain), then T-02 (workspace).
- **Waiting on the owner:** O-1 (Pyth API key) and O-2 (devnet SOL) before T-04.
- **Last session:** 27 Sep, session 0. Repository set up: docs, ADRs, agent configuration. No product
  code.

## Owner checklist

Things only Arth can do. An agent that needs one stops and asks with the exact steps.

| # | Needed by | What | State |
|---|---|---|---|
| O-1 | T-04 | Pyth Terminal account and API key (free trial) → `PYTH_API_KEY` in `.env`. Confirm the trial lasts until 23 Oct, or approve Starter at $500 a month for one month. | Open |
| O-2 | T-04, T-16 | About 6 devnet SOL to the deployer (`solana address`) via faucet.solana.com with GitHub sign-in | Open |
| O-3 | T-16 | Devnet USDC from faucet.circle.com for the makers and a buyer, or approve a tUSDC test mint | Open |
| O-4 | M3 gate, demo | A small real Jupiter Perps SOL long on mainnet (5–10x, $10–20 collateral). Optional; the owner's own money. | Open |
| O-5 | ~2 Oct | Register on hackathons.solana.com; share the rules text and any bounties when they're published | Open |
| O-6 | T-25 | Approve the design direction | Open |
| O-7 | T-32 | Hosting and RPC accounts: Vercel, Fly.io, an RPC provider's free tier | Open |
| O-8 | T-33 | Mainnet canary go or no-go (about 2.5 SOL of rent plus about 20 USDC) | Open |
| O-9 | T-22, T-34 | Create the GitHub repository (public at submission) and approve pushes | Open |
| O-10 | T-34 | Review the README's AI disclosure table | Open |
| O-11 | T-35 | Record the videos, or approve the agent's narration | Open |
| O-12 | After judging | Move the upgrade authority to a hardware wallet or Squads v4 with a timelock | Open |

## Gates

A gate is a stop point. Fill in the table, then stop for the owner's go or no-go.

### M0 gate: the spike (target 28 Sep)

| Check | State | Result |
|---|---|---|
| A live update posted and read at `Full` by our program on devnet (or Surfpool) | — | |
| A historical update (≥ 30 min old) posted and read at `Full` | — | |
| One receiver flavour end to end; crates and npm resolve with Anchor 1.2 (ADR 0008) | — | |
| The Pyth API key works for the stream and for history; rate limits noted | — | |
| Cost (lamports, transactions, compute units) and latency (tick → confirmed) per proof | — | |
| RESEARCH.md §8 questions 1–10 answered | — | |

### M1 gate: the program (target 30 Sep)

| Check | State | Result |
|---|---|---|
| Every PROTOCOL.md §4 test green | — | |
| The invariant test green: ≥ 10,000 steps, ≥ 50 seeds | — | |
| Audit #1 findings fixed or ticketed | — | |
| Deployed and initialized on devnet; program id recorded | — | |

### M2 gate: the services (target 1 Oct)

| Check | State | Result |
|---|---|---|
| `pnpm e2e:devnet` green twice in a row: a real touch paid, an expiry credited, the invariant checked on-chain after every step | — | |
| Transaction signatures recorded here | — | |

### M3 gate: positions (target 2 Oct)

| Check | State | Result |
|---|---|---|
| Liquidation price within 0.5% of Jupiter's UI (O-4), or an exact match to the reference on fixtures | — | |

### M4 gate: the web app and feature freeze (4 Oct, 23:59 UTC)

| Check | State | Result |
|---|---|---|
| Wallet connect → armed cover in under 60 s on devnet | — | |
| A real touch shows its proof card | — | |
| Usable at 375 px; axe clean on key pages | — | |
| Ed25519 → `fill_quote` adjacency survives Phantom, Solflare and Backpack | — | |

### M5 gate: ship (8 Oct, 12:00 UTC)

| Check | State | Result |
|---|---|---|
| Audit #2 clean | — | |
| Live URL works in a fresh browser; services healthy | — | |
| Videos cut and uploaded | — | |
| Submitted | — | |

## Backlog

Ordered by dependency. Each item is one or a few commits, each green. **Verify** is the acceptance
check. Agent: `program` = program-engineer, `offchain` = offchain-engineer, `web` = web-engineer,
`research` = researcher, `lead` = the main session.

| ID | M | Work | Depends | Agent | Verify | State |
|---|---|---|---|---|---|---|
| T-01 | M0 | Toolchain: `avm install 1.2.0 && avm use 1.2.0`; record the versions in RESEARCH.md §1 | — | lead | `anchor --version` is 1.2.0; the table updated | todo |
| T-02 | M0 | Workspace: root `package.json` scripts (AGENTS.md → Commands), `pnpm-workspace.yaml`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `Anchor.toml`, Cargo workspace (release `overflow-checks = true`), `programs/pyth-spike` | T-01 | lead | `pnpm check` runs; `anchor build` builds the spike | todo |
| T-03 | M0 | `pyth-spike`: one instruction running PROTOCOL.md §4.6 checks 3–7 on a `PriceUpdateV2` and logging the result; LiteSVM tests with synthetic updates (`Full` passes, `Partial` fails, window edges) | T-02 | program | `cargo test` green; the fixture helper reusable in M1 | todo |
| T-04 | M0 | `spike/post-proof.ts`: post a live and a ≥ 30-minute-old update on devnet (and Surfpool) and call the spike; measure cost and latency | T-03, O-1, O-2 | offchain | Signatures, `Full`, `publish_time` and measurements recorded in RESEARCH.md §8 | todo |
| T-05 | M0 | Accept ADR 0008: flavour, exact versions, measurements | T-04 | lead | ADR 0008 says Accepted; lockfiles match it | todo |
| T-06 | M0 | **M0 gate**: fill the table, report, stop | T-01…T-05 | lead | Owner's go or no-go | todo |
| T-07 | M1 | `programs/kiss` skeleton: constants, state in exact field order, errors, the quote codec, the Ed25519 parser as pure functions | T-06 | program | Unit tests: golden message decodes to §6.4 fields; golden Ed25519 data parses; each malformed header, index, offset and length rejected; account sizes (`8 + INIT_SPACE`) are 125, 49 and 189 bytes | todo |
| T-08 | M1 | `initialize` (upgrade-authority gate) and `update_config`; a LiteSVM harness with `ProgramData` | T-07 | program | PROTOCOL.md §4.1–4.2 tests | todo |
| T-09 | M1 | `maker_deposit` and `maker_withdraw` | T-08 | program | §4.3–4.4 tests | todo |
| T-10 | M1 | `fill_quote` | T-09 | program | Every §4.5 test, including offset redirection and replay | todo |
| T-11 | M1 | `prove_touch` | T-10 | program | Every §4.6 test, including window edges, grace edge and the batch of 3 | todo |
| T-12 | M1 | `settle_expired` | T-11 | program | §4.7 tests; the time partition | todo |
| T-13 | M1 | The invariant property test, I1–I6 | T-12 | program | ≥ 10,000 steps over ≥ 50 seeds, green | todo |
| T-14 | M1 | Delete `programs/pyth-spike`; move the fixture helper into the kiss tests | T-11 | program | The workspace builds; all tests green | todo |
| T-15 | M1 | `/audit` #1 on the program; one commit per fix | T-13 | lead | Findings table in Audits; none open above Low without a ticket | todo |
| T-16 | M1 | Devnet deploy (owner approves) and `initialize` with the devnet defaults; decide Circle USDC or tUSDC; record the program id in `.env.example`, README and here | T-15, O-2, O-3 | lead | `solana program show`; Config read back; **M1 gate** | todo |
| T-17 | M2 | `packages/pricing`: touch probability, ask, premium, delta, EWMA, liquidation readout | T-06 | offchain | PRICING.md golden vectors at the stated tolerances; fast-check properties | todo |
| T-18 | M2 | `packages/sdk`: IDL copy script, PDAs, `encodeQuote`/`decodeQuote`, the Ed25519 instruction builder, builders for all 7 instructions, account fetchers with `memcmp` | T-12 | offchain | Golden vector round trip; the builder's Ed25519 data matches the golden sha256; offsets match §3 | todo |
| T-19 | M2 | `apps/maker`: `/health`, `/quote`, Hermes prices, the policy, `node:crypto` signing, rate limit, CORS, JSON logs; runs as A (fixed) and B (EWMA) | T-17, T-18 | offchain | Unit tests (validation, each refusal, the signature verifies, the message decodes to the request); a local quote decodes in the SDK | todo |
| T-20 | M2 | `apps/keeper`: watch, stream, prove (batching, idempotent ATA create), settle, `/health`, and the CLI `prove --cover --at [--dry-run]` | T-18 | offchain | Unit tests for trigger selection; exercised by T-21 | todo |
| T-21 | M2 | `scripts/`: `init-config`, `fund-maker`, `arm-demo`, `e2e-devnet` | T-16, T-19, T-20 | offchain | **M2 gate**: `pnpm e2e:devnet` green twice; signatures recorded | todo |
| T-22 | M2 | CI (GitHub Actions): lint, typecheck, Vitest, program tests, gitleaks over the full history, `pnpm audit`; actions pinned by SHA | T-17, O-9 | lead | A green run on GitHub | todo |
| T-23 | M3 | `packages/jupiter`: 9 position PDAs, `Position`/`Custody` decode (IDL vendored with attribution), liquidation price, mainnet fixtures | T-06 | offchain | Fixture tests; `BPS_POWER`/`RATE_POWER` and the `Pricing` layout verified from the IDL (RESEARCH.md §4) | todo |
| T-24 | M3 | Liquidation readout: Jupiter + pricing, with the trigger buffer | T-17, T-23 | offchain | **M3 gate** (O-4, or fixture parity) | todo |
| T-25 | M4 | Design direction with the impeccable skill: tokens, key screens, the proof card; owner approval | O-6 | web | Owner approves | todo |
| T-26 | M4 | `apps/web` shell: Next.js 16, CSS tokens, wallet-adapter, network badges, env validation, `/api/pyth/*` and `/api/positions`, CSP | T-18, T-25 | web | Builds; route handlers keep secrets server-side (grep the client bundle) | todo |
| T-27 | M4 | Cover ticket: position or manual → trigger (buffer) → window → payout → probability table → quote race (decode, compare, TTL) → buy | T-19, T-24, T-26 | web | A buy on devnet from the UI in under 60 s | todo |
| T-28 | M4 | My covers and cover detail: price-versus-trigger chart, window shading, proof card, live status | T-20, T-26 | web | A demo touch shows up with its proof card | todo |
| T-29 | M4 | Makers page (balances, exposure, delta and hedge as display) and the how-it-works page | T-26 | web | Numbers match the SDK and pricing outputs | todo |
| T-30 | M4 | Playwright smoke and axe (no wallet), 375 px; manual wallet adjacency check (ADR 0007) | T-27…T-29 | web | **M4 gate**; feature freeze | todo |
| T-31 | M5 | `/audit` #2 across everything; one commit per fix | T-30 | lead | Audits table clean | todo |
| T-32 | M5 | Hosting: web on Vercel; makers and keeper on Fly.io; RPC provider; secrets; health checks; alive until 23 Oct | O-7, T-30 | lead | The live URL and health endpoints green from outside | todo |
| T-33 | M5 | Mainnet canary: deploy, `initialize` with `max_payout` 10 USDC, one real cover | O-8, T-31 | lead | Mainnet signatures recorded | todo |
| T-34 | M5 | README final (why Solana, verify a proof yourself, ids, links, AI disclosure, disclosures); consolidate the docs | T-31, O-10 | lead | Owner read-through | todo |
| T-35 | M5 | Pitch (≤ 3:00) and technical (≤ 5:00) videos per DEMO.md | T-32, O-11 | lead | Uploaded; links work logged out | todo |
| T-36 | M5 | Submit by 8 Oct 12:00 UTC; the keep-alive plan | T-34, T-35 | lead | **M5 gate** | todo |

**Stretch, only after the M4 gate:** S-1 Phoenix positions (Hawkeye) · S-2 auto-rescue into Phoenix
margin (Rise CPI) · S-3 a Blink for a cover · S-4 a two-tick or TWAP trip rule · S-5 closing covers
after `valid_until` to refund rent · S-6 events and an indexer · S-7 a pooled maker vault.

**Cut order when behind:** T-33 → T-22 → T-29's makers page (keep how-it-works) → maker B's EWMA
(both makers run fixed σ at different values) → `Up` covers → T-23 (manual trigger entry only).
**Never cut** the proof of touch, the RFQ fill, full collateral, the invariant test, the live URL or
the videos.

## Audits

None yet. `/audit` appends a table here: date, commit range, and for each finding its ID, severity,
area, finding, fix commit and state.

## Corrections

When a document turns out to be wrong, fix it in the same commit and add a row.

| Date | Doc and section | Was | Now | Evidence |
|---|---|---|---|---|
| 27 Sep | RESEARCH.md §2, push feeds | "55 seconds heartbeat / 0.5% deviation … too coarse" | Mainnet pro-compatible feeds update every 5 s, legacy ~53 s, devnet both ~320 s; makers and the web price keylessly from mainnet | 20 s and 3 min samples of the feed accounts (RESEARCH §2 table) |
| 27 Sep | PRICING.md §4, PROTOCOL.md §8 | Stale above 5 s; seven refusal reasons | Stale above `MAKER_MAX_PRICE_AGE_SECS` (10 s); `insufficient_capital` added | A live maker on the push feeds saw ages of ~1–7 s; without the capital check a quote's fill fails on chain |
| 27 Sep | PROTOCOL.md §4 | `InterfaceAccount<Mint>`, `Interface<TokenInterface>` | Classic SPL Token only (ADR 0014) | Token-2022 transfer fees break I1; a permanent delegate could drain the vault |
| 27 Sep | ADR 0011 | Transactions built with `@anchor-lang/core` | The SDK encodes them itself, pinned to the IDL by tests (ADR 0015) | 41 SDK tests incl. IDL conformance |
| 27 Sep | Product name; PROTOCOL.md §2, §6.1, §6.4 + App. A | Tripwire; `QUOTE_DOMAIN` = `TRIPWIRE_QUOTE_1` | Kiss; `QUOTE_DOMAIN` = `KISS_QUOTE_00001` | Golden vectors regenerated from the App. A script with the same seeds (`verifies true`) |
| 27 Sep | PROTOCOL.md §6.2, PRICING.md §4 | `valid_until` = now + TTL, windows from "now" (the maker used its machine clock) | `valid_until` and windows by the cluster's `Clock` (an offset refreshed every 5 s); price age stays on the machine clock | On Surfpool the chain ran 5 s ahead, so 10 s quotes lived ~5 s and expired in the browser before a click; maker tests pin both clocks |

## Session log

| Date | Session | What happened |
|---|---|---|
| 27 Sep | 0 | Idea chosen. The strategy report is outside the repo, in `../discuss/reports/`, and calls it AIRBAG; renamed Tripwire because the owner already has a project called Airbag. Repository set up: brief, research, protocol and pricing specs with golden vectors, ADRs 0001–0013, architecture, security, demo plan, this backlog, and the agent configuration (AGENTS.md, CLAUDE.md, `.claude/`). No product code. |
| 27 Sep | 1 | Rename: repository `tripwire/` → `kiss/`; brand Tripwire → Kiss everywhere, including `programs/kiss`, `KISS_*` env vars and the `KissError` type; `QUOTE_DOMAIN` → `KISS_QUOTE_00001` with §6.4 golden vectors regenerated from the Appendix A script (same seeds, `verifies true`). No product code exists yet, so the rename touches docs and config only. |
