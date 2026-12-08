# Security

What Kiss protects, how, and what it can't promise. The design decisions behind these controls are
in [adr/](adr/); the rules they enforce are in [PROTOCOL.md](PROTOCOL.md).

## Reporting a vulnerability

Report it privately through GitHub's private vulnerability reporting on this repository (Security →
Report a vulnerability), not in a public issue. Include the affected component, the commit, and a
reproduction if you have one. Kiss runs on devnet with test USDC today; nothing on mainnet holds
funds.

Kiss has had no third-party audit. The reviews below were run by its developers.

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

Test files are under `programs/kiss/tests/program/` unless another path is given.

| ID | Threat | Control | Where | Test |
|---|---|---|---|---|
| S1 | Forged or altered quote | The Ed25519 precompile verifies; the program reads the verified bytes and binds the public key to `quote.maker` and the maker account. `fill_quote` must be top-level (`get_stack_height() == 1`), because under CPI the instructions sysvar's "current index" is the outer transaction's, so "directly before this one" would resolve against the wrong list | `fill_quote`, `ed25519.rs` | `fill_quote.rs`: other signer, altered byte, corrupted signature; `cpi.rs`: a real cross-program invocation is rejected |
| S2 | Offset redirection (precompile verifies bytes in another instruction) | All three instruction-index fields must be `0xFFFF`; offsets bounds-checked; key and message read from this instruction | `ed25519.rs` | `src/ed25519.rs` unit tests; `fill_quote.rs` offset redirection |
| S3 | Quote replay | Cover PDA from (maker, nonce): `init` fails while the cover exists. A cover closes only after `window_end + grace`, when its quote's window has ended, so the old quote can't arm it again (ADR 0017) | `fill_quote`, `close_cover` | `fill_quote.rs`, `close_cover.rs` |
| S4 | A copier front-runs the buyer's fill | `quote.buyer == signer` | `fill_quote` | `fill_quote.rs` |
| S5 | Replay across deployments or clusters | `domain`, `program_id` and `usdc_mint` are in the signed bytes | `quote.rs` | `fill_quote.rs` |
| S6 | Buying after the price already touched | `window_start` = fill time + start delay; proofs need `publish_time ≥ window_start`; 10 s quote TTL; maker-safe pricing from now | `fill_quote`, `prove_touch`, `apps/maker` | `prove_touch.rs` window boundaries |
| S7 | A fake price account | `Account<PriceUpdateV2>` owner check against the ADR 0008 receiver | `prove_touch` | `prove_touch.rs` |
| S8 | A partially verified update | Require `VerificationLevel::Full` | `prove_touch` | `prove_touch.rs` |
| S9 | A stale or out-of-window proof | `publish_time` within the window; `ProofTooLate` after grace | `prove_touch` | `prove_touch.rs` |
| S10 | An outlier tick | `conf × 10,000 ≤ max_conf_bps × price`, with the limit copied in at fill | `prove_touch` | `prove_touch.rs` |
| S11 | Feed or exponent games | Exact equality with the cover's `feed_id` and `expo` | `prove_touch` | `prove_touch.rs` |
| S12 | Payout redirected | `buyer_usdc` authority = `cover.buyer`, mint = `config.usdc_mint` | `prove_touch` | `prove_touch.rs` |
| S13 | Double payout or double settlement | The status machine plus the time partition | `prove_touch`, `settle_expired` | `settle_expired.rs`, `invariants.rs` |
| S14 | Maker default | Full collateral at fill | `fill_quote` | `invariants.rs` (I1) |
| S15 | A maker's balance taken by others | Withdraw needs the maker's authority; settlement credits only `cover.maker`'s PDA | `maker_withdraw`, `settle_expired` | `maker.rs`, `settle_expired.rs` |
| S16 | Admin rug | No instruction lets the admin move funds; config changes skip existing covers; pause blocks fills only | All | `initialize.rs` |
| S17 | Initialization front-run | `initialize` requires the upgrade authority | `initialize` | `initialize.rs` |
| S18 | Arithmetic overflow | Checked math; u128 for the confidence product | All | Unit and property tests |
| S19 | Account substitution (vault, mint, token program, PDAs) | `address`, `seeds`, `has_one`, `token::*` constraints; typed accounts | All | Every instruction's test file |
| S20 | A secret leaks (Pyth key, RPC key, keypairs) | Server side only; never `NEXT_PUBLIC_*`; logs and `/health` redact; gitleaks before every push | `apps/*`, CI | gitleaks in CI; a grep of the web build for server-only names |
| S21 | A maker's hot key is compromised | The attacker can sell mispriced covers from that maker's balance, bounded by its deposits. Keep hot balances small; rotate by withdrawing and redepositing under a new key | Operations | — |
| S22 | Quote abuse (free option, spam) | 10 s TTL, minimum distance, per-IP rate limit, maximum payout per quote, body limit | `apps/maker` | `apps/maker/test/` |
| S23 | Upgrade-authority compromise (Drift, Apr 2026: durable-nonce pre-signing) | Before mainnet: a hardware wallet or Squads v4 with a timelock; never pre-sign, never blind-sign, no durable nonces | Operations | — |
| S24 | Supply chain | Exact pins and lockfiles; pnpm install scripts denied unless approved; `pnpm audit` and gitleaks in CI | Repo | CI |
| S25 | A Token-2022 mint (transfer fee breaks solvency; permanent delegate drains the vault; transfer hook runs foreign code) | Classic SPL Token only: `Account<Mint>`, `Account<TokenAccount>`, `Program<Token>` (ADR 0014) | All | `initialize.rs`: a non-SPL-Token mint fails `initialize` |
| S26 | A known advisory in a transitive dependency | `pnpm audit --prod` fails CI on any advisory not yet handled. Reachable ones are pinned to their patched versions by overrides in `pnpm-workspace.yaml` (ws 8.23 and 7.5.14: the keeper's RPC websockets; cross-spawn 7.1.0 and terser 5.51.3: same dependency chains as below). Assessed-unreachable ones are listed by GHSA ID there, each with why it can't be reached here: toml 3 via Anchor 0.29 in the keeper parses no untrusted input (six GHSA IDs at the same boundary); uuid 8 and stream-json 1 sit in web3.js's JSON-RPC client (four GHSA IDs at the same boundary: the client parses only our configured RPC's replies); shell-quote 1.10 and braces 3 sit in the React Native CLI that the Solana mobile wallet adapter pulls in, which Kiss never runs; source-map-js 1.2 processes only our own build's maps; sharp 0.35 optimizes no image Kiss serves (no next/image) | Repo | CI |
| S27 | The server's keyed mainnet RPC quota spent by a spray of wallet addresses to `/api/positions` | A 5 s cache per wallet; each uncached read takes a per-client token (only behind a proxy that appends `X-Forwarded-For`, `WEB_TRUST_PROXY=true`), a global token (burst 30, 5 a second) and one of 8 in-flight slots, or gets 429 | `apps/web` | `apps/web/test/throttle.test.ts` |
| S28 | The test faucet abused: a spray of wallets drains its SOL float, or it runs where money is real | Off unless the server holds `FAUCET_KEYPAIR`; off in a mainnet build, and sends only to a cluster whose genesis hash is devnet's, or a validator on the same machine; hands out nothing unless its key is the deployment mint's authority; tops a wallet up only while it holds under half a grant; per client two grants per 10 minutes (behind a trusted proxy), globally a burst of 5 then one per 30 s. Its key holds only a test mint's authority and a small SOL float, which is the ceiling on what a spray of fresh wallets can take; `FAUCET_SOL=0` stops SOL grants | `apps/web` | `apps/web/test/faucet.test.ts` |
| S29 | The browser's RPC relay (`/api/rpc/<cluster>`) used to spend the server's keyed RPC quota | Only the methods the app sends; `getProgramAccounts` for the Kiss program only; no batches; identical reads within a second share one upstream call; per-client and global limits; the key never in a response or a log | `apps/web` | `apps/web/test/relay.test.ts` |
| S30 | Another program spoofs a cover's history or proof receipt with matching log text | Accept logs only while Kiss is executing, excluding CPI callees; reconstruct terms from the local Ed25519 instruction immediately before the matching Kiss fill, bound to the program, maker and cover PDA | `packages/sdk/src/history.ts`, `apps/web/src/lib/covers.ts` | `packages/sdk/test/history.test.ts` |
| S31 | A production build renders a custom deployment as the wrong cluster, offering the burner wallet and wrong explorer links | A production build with a custom program, mint or RPC but no `NEXT_PUBLIC_SOLANA_CLUSTER`, or with an unrecognised name, fails in `next.config.ts`; a build with no overrides is the public devnet deployment | `apps/web/next.config.ts`, `apps/web/src/lib/cluster.ts` | `apps/web/test/cluster.test.ts`; `pnpm build:web` |
| S32 | Public metadata and social cards bypass the RPC relay's quota controls | The shared server cover reader admits at most 4 reads in flight and a burst of 12, refilling 2 per second; identical pending reads coalesce and hits/misses cache for 5 s in a map capped at 1,000 addresses. These are per-instance limits, not an aggregate hosting quota | `apps/web/src/server/cover.ts` | `apps/web/test/server-cover.test.ts` |
| S33 | Address-mention spam hides a receipt, or unavailable transactions/logs produce a false reconstruction | Paginate newest-first in 25-mention pages, stopping at the latest fill; at most 200 mentions per attempt. Missing transactions, truncated/unbalanced logs, target lifecycle instructions without matching events, incomplete lifetimes, repeated pages and ambiguous same-slot order fail unavailable. Proof links use that lifetime and match the displayed cover; RPC completeness remains a trust assumption | `packages/sdk/src/history.ts`, `apps/web/src/lib/covers.ts` | `packages/sdk/test/history.test.ts`, `apps/web/test/cover-history.test.ts`, `cover-view.test.ts` |
| S34 | A short keeper restart exhausts grace replaying already checked long windows | Persist scoped/lifetime-bound conservative coverage and a fsynced invalidation journal, including pending-snapshot and late-tick invalidations; fail health on storage errors/staleness or infeasible cumulative restart work | `apps/keeper/src/{checkpoint,sweep,recovery,keeper}.ts` | `apps/keeper/test/{checkpoint,checkpoint-recovery,sweep-coverage,recovery,keeper-coverage}.test.ts` |
| S35 | A hostile or lying mainnet RPC fabricates Phoenix position data (Hawkeye return data) to steer a buyer's trigger | The return-data program id must be Hawkeye's before decoding; decodes fail closed on magic, version or length mismatches; and the data only ever *suggests* a trigger the buyer sees and confirms — covers are bought on the signed quote's terms, never on position data | `packages/phoenix/src/hawkeye.ts`, `apps/web/app/api/positions/route.ts` | `packages/phoenix/test/phoenix.test.ts` (foreign and malformed returns) |
| S36 | A malformed or repeated upstream price entry makes the keeper's sweep treat unchecked seconds as checked, or a maker price a cover off bad data | Every Hermes and Benchmarks entry is domain-checked the same way — positive i64 price, u64 confidence, i32 exponent, safe-integer publish time, a requested feed only. History failures leave the span queued, never retired; a live stream event that fails is skipped, not applied. A feed repeated with identical terms becomes one tick; a repeat with different terms is malformed. Submitted proofs are still verified on chain | `packages/sdk/src/prices.ts` | `packages/sdk/test/benchmarks.test.ts`, `hermes-live.test.ts`, `apps/keeper/test/history-validation.test.ts` |

## Key custody

| Key | Controls | Held | Rotation |
|---|---|---|---|
| Program upgrade authority | Replacing the program | Devnet: the deployer's local keypair. Before mainnet: a hardware wallet or Squads | Transfer authority to the multisig |
| Program keypair (`target/deploy/kiss-keypair.json`) | The program address | Gitignored; keep an offline backup (a fresh clone doesn't have it) | Can't be rotated: the address is permanent |
| `Config.admin` | Pause and parameters | The upgrade authority's key | No admin rotation instruction |
| Maker authorities | Their free balances and their quote signatures | `.keys/` locally; a mode-600 env file on the services host | Withdraw, new key, redeposit |
| Keeper | Transaction fees only | `.keys/keeper.json` locally; a mode-600 env file on the services host | Any time; holds no funds but fees |
| Faucet (the tUSDC mint authority) | Minting test USDC; the faucet's small SOL float | `.keys/faucet.json`; a sensitive value on Vercel | Can't be rotated: the mint is fixed at `initialize`, so losing this key ends test USDC for the deployment |
| Pyth API key | Price data | `.env`; a sensitive value on Vercel; the services' env files | Pyth Terminal |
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
   from Pyth's signed history time it didn't check live (a restart, a dropped stream, a proof that
   failed to land). Durable coverage bounds short-restart replay, not all recovery: cold/lost-state
   starts, long outages, excessive concurrent windows, storage/IO errors, provider omissions,
   reorgs, insufficient fees and blocked proof confirmation can still lose a touch. Health exposes
   conservative deadline-ordered restart work and checkpoint freshness (PROTOCOL §9); permissionless
   fills are not admitted by that budget. Accepted-input crash durability begins at successful
   journal fsync, not callback entry. Anyone can find and prove a touch from history with
  `cli.ts prove --scan`.
- **Tick granularity.** Only published Pyth aggregate ticks count. An exchange wick between ticks
  doesn't.
- **One tick is enough.** A single signed tick can trip a cover. Pyth's aggregation and our
  confidence filter narrow this; a two-tick or TWAP rule is future work.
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
- **Legal status.** A cover is a fully collateralized binary contract, not insurance. A mainnet launch
  may need geographic restrictions. The UI says "cover", never "insurance".
- **Upgrades.** Until the upgrade authority moves to a multisig or is burned, its holder can change
  the program.

## Operational checks

- **Invariant monitor.** After every keeper cycle, confirm `vault.amount ≥ Σ Maker.free + Σ armed
  payouts` from a fresh read. The reads aren't atomic, so only a shortfall seen in two consecutive
  cycles counts. If it ever does, the keeper logs `insolvent` and answers 503 on `/health`, and the
  admin pauses fills (`pnpm ops pause --yes`). It can only fail if the program is wrong.
- **Before each push:** `gitleaks git . --redact`.
- **After any change to the program, the quote format or another money path:** a security review,
  recorded below.

## Review history

Internal reviews, newest first. Scope and verification are recorded below; these do not replace an
independent audit. `close_cover` was mutation-tested when it was added (removing either guard fails
a test). Review 8's nine confirmed findings have separate remediation commits, now running: the
keeper and ops code was deployed to the devnet services on 8 Dec 2026, and the web and SDK fixes
ship in the Vercel deployment. No program upgrade was needed (none of Review 8's findings were in
the program). Unverified operational hypotheses and hardening observations remain; they are not
cleared by that deploy.

### Review 9, 8 Dec 2026: `1834139`, the Pyth key restored

Turning the Pyth API key back on (it had been answering HTTP 403, so the keyless fallback hid this)
exercised the keeper's Benchmarks sweep for the first time in a while and the live services logged
`Benchmarks: malformed update`. Root cause: Benchmarks repeats a requested feed within one entry,
with identical terms (55 of 805 entries across SOL/USD, ETH/USD and BTC/USD; none differed —
RESEARCH.md §1). The history parser rejected any repeated feed, so a genuine response read as
malformed and the sweep could not check those seconds; only the live stream and the keyless path
were proving at all. Not a funds bug: a submitted proof is verified on chain regardless, and the
seconds stayed queued rather than being retired as checked. The sweep parser now keeps one tick per
feed from identical repeats and still fails closed on a conflicting repeat (S36). Fixed in the
parser used by both the sweep and `cli.ts prove --scan`. No on-chain or money-path bypass was
established; the failure mode was a missed-but-recoverable historical proof, not a false one.

### Review 8, 25 Nov 2026: `3f918f2`, full local source review

Reconstructed accounts, authorities, PDAs, value flows and I1–I6, and reviewed the program, SDK,
maker, keeper, web and operations in separate read-only lanes. This is an internal AI-assisted
review, not the independent audit required before mainnet. No deploy, fund transfer or push.

| ID | Severity | Area | Finding | Fix |
|---|---|---|---|---|
| A8-1 | Medium | keeper | A stalled or never-started Hermes stream left trailing history unopened, so a valid touch could go unproven | `79784da`: open newly eligible history from the cluster clock; preserve a per-cover frontier and failed-proof ranges |
| A8-2 | Medium | keeper | A short restart replayed already checked long windows and exhausted default grace before a valid touch | `dc75b78`: durable coverage + invalidation journal and cumulative recovery-capacity health (S34, ADR 0018) |
| A8-3 | Medium | keeper | Deadline-unaware proof backoff could suppress every remaining retry after a transient error | `f1eb01f`: cap rest one second before the cluster proof deadline, retaining in-flight protection |
| A8-4 | Medium | sdk/keeper | Malformed HTTP-200 history was converted to empty updates and retired unchecked time | `46f5d68`: reject invalid/missing fields, feeds, scalar domains and binary encoding; keep the gap for recovery |
| A8-5 | Medium | sdk | Reconstruction combined authentic terms and outcomes from different lifetimes at a reused Cover PDA | `bd3f878`: select the latest ordered fill and restrict terminal/close events to that lifetime; reject ambiguity |
| A8-6 | Medium | ops | Rollout reported success after a failed Compose start or exhausted unhealthy-service checks | `7427aaf`: preserve Compose's exit status and fail on bounded health-check exhaustion |
| A8-7 | Medium | web | Public cover metadata and image reads bypassed keyed-RPC admission controls | `1ec8961`: guard the shared reader, coalesce pending reads and bound hit/miss caching (S32) |
| A8-8 | Medium | web | Unrelated address mentions pushed fills/proofs past a 25-transaction lookup, hiding closed receipts | `b3434d6`: paginate through at most 200 mentions, stop at the latest fill and distinguish incomplete history from missing; bind proof links to that lifetime |
| A8-9 | Medium | sdk/web | Truncated successful transaction logs hid the newest lifecycle, returning an older paid receipt or falsely missing cover | `4d5a3c9`: reject incomplete execution logs at both history boundaries; decode target lifecycle instructions before discarding mentions and require matching attributed events (S33) |

Verification for A8-1: the no-first-tick and stalled-final-second regressions both failed before
the fix; also assert retries and that late stream recovery cannot reopen swept history. Passed:
lint, types, 183 TypeScript tests, Anchor SBPF-v2 build, 12 Rust unit and 96 LiteSVM tests (including
12,800 invariant steps), clippy, rustfmt and the history secret scan (staged-scan caveat below).
Anchor 1.2.0 uses the locally installed Solana build tools 4.4.0, not the documented 3.1.14 toolchain.
The local program-keypair address mismatch was left unchanged; deployed-binary equivalence, live
oracle completeness and extension wallets are Not machine-verified.

A8-3 regressions reproduce a transient error two seconds before the deadline with both positive
and negative machine/cluster offsets; normal five-second rest still applies with ample slack.
The one-second retry margin is scheduling protection, not a promise that a transaction will land.
Verification for A8-3: full checks passed with 186 TypeScript tests, 12 Rust unit and 96 LiteSVM
tests, unchanged 12,800 invariant steps, lint, types, clippy, rustfmt and the history secret scan
(staged-scan caveat below).

A8-4: malformed-response tests and the HTTP-200 `[{}]` recovery regression failed before the fix.
Schema checks preserve integer boundaries and require every requested feed; synthetic bytes in
these tests do not establish receiver cryptography. Provider completeness, sparse intervals and
sub-second retention remain Not machine-verified. Full checks passed with 211 TypeScript tests,
12 Rust unit and 96 LiteSVM tests, unchanged invariant steps and the history secret scan
(staged-scan caveat below).

A8-5: failing signed-lifetime regressions cover old-trip/new-expiry, newest Armed, and a close
followed by refill in the same transaction. Also check old-expiry/new-trip, incomplete/conflicting
outcomes and duplicate transactions. The input contract requires newest-first total execution
order and history through the latest fill; unavailable/paginated RPC history and CPI fills remain
limitations, not fabricated receipts. Full checks passed with 216 TypeScript tests, 12 Rust unit
and 96 LiteSVM tests, unchanged invariant steps and the history secret scan (staged-scan caveat below).

A8-6: inert local shell stubs reproduced false success for failed Compose, HTTP 503 and timed-out
probes at `bd3f878`; no settings, keypair, SSH, Docker or network was used. Regression tests also
cover a transport failure after HTTP 200 and each service failing independently. Full checks
passed with 224 TypeScript tests, 12 Rust unit and 96 LiteSVM tests, unchanged invariant steps,
the history secret scan and shell syntax checks (staged-scan caveat below).
Live rollout/revision attestation is Not machine-verified.

A8-7: the local mocked-RPC regression admitted 100 distinct concurrent reads and 20 identical
reads before the fix, versus 4 and 1 after. Also check sequential token exhaustion/refill, the
5-second TTL, malformed input and failure recovery. Full checks passed with 228 TypeScript tests,
12 Rust unit and 96 LiteSVM tests, unchanged invariant steps and the history secret scan
(staged-scan caveat below). Browser checks against a local fixture RPC confirmed the generic metadata
title and both PNG social endpoints; an initial fixture CORS error was corrected for the page check.
No public RPC was exercised.

A8-8: failing regressions reproduced the page-one cutoff, a missing successful transaction being
silently skipped, and a proof link from an earlier lifetime. The fix also checks the 200-mention
budget, cursor progress, same-slot ambiguity, failed mentions, incomplete lifetimes and matching
displayed terms. Full checks passed with 238 TypeScript tests, 12 Rust unit and 96 LiteSVM tests,
unchanged invariant steps and both secret scans. Offline browser checks confirmed a closed receipt
and its proof behind 25 unrelated mentions; scan exhaustion and a null transaction report
unavailable, while exhausted unrelated history reports missing. No page errors occurred. A private
LiteSVM check executed 25 successful System transfers with an unrelated readonly cover account,
both before and after its buyer closed it; the cover was unchanged. Actual RPC address-index
population, transaction-v1 decoding and intra-slot total-order recovery are Not machine-verified.

A8-2: the baseline one-day restart missed a final-minute touch under default grace; durable
recovery now pays in the local synthetic-history regression without replaying the whole day.
Real temporary-file tests cover strict bounded codecs, corrupt/missing journals, queued captures,
absent-record invalidation, fsync/rename/pruning failures and scope/lifetime binding. Fresh read-only
review found skipped-prefix loss, expiry/clock-rollback loss and quadratic health work; lead
regressions reproduced each before the fix. A delayed old poll also overwrote a newer same-PDA
refill; its failing runtime regression now preserves the newer window. The bounded-state health
probe fell from 3.78 seconds before indexing to below its 500 ms regression limit locally.
Full checks passed with 296 TypeScript tests, 12 Rust unit and 96 LiteSVM tests (unchanged 12,800
invariant steps), lint, types, clippy and rustfmt; secret scans are recorded with the commit.
Compose YAML and Bash syntax were checked, not executed. Actual deployment volume ownership,
power-loss/fsync semantics, live provider completeness/shared quotas and confirmation throughput
remain Not machine-verified. Persistence failures and outages outside the reported envelope remain
best-effort, not a payout guarantee; shutdown does not await every already-running proof.

A8-9: actual SDK and web-loader fixtures reproduced an old 100-USDC paid receipt/proof instead of
a newer expired 200-USDC lifetime; all-truncated history falsely returned missing. Ten failing
regressions now pass, covering truncation markers, unfinished invocations and successful lifecycle
instructions without their attributed events. Additional guards cover empty logs, mismatched
invocation depth/exits, unresolved instruction identities, unrelated covers and complete combined
expiry/close execution. Full checks passed with 319 TypeScript tests, 12 Rust unit and 96 LiteSVM
tests, unchanged invariant steps, lint, types, clippy, rustfmt and explicit history/staged secret
scans. Offline Chromium checks confirmed unavailable (never missing/paid/proven) for truncated
history, the correct 200-USDC expiry with complete logs, and the existing paid receipt/proof as a
positive control;
no page or console errors in the final run. An initial fixture CORS error and incorrect heading
selector were corrected before that run. Actual validator log-exhaustion execution, deployed log
limits, RPC completeness and transaction-v1 decoding remain Not machine-verified. No on-chain
payout, quote-authentication or vault-drain bypass was established.

Remaining review observations are not confirmed exploits: maker chain-cache freshness, explicit
direct-versus-CPI fill policy, aggregate new-cover exposure limits, unassigned vault donations,
artifact digest pinning and bounded memory during keeper persistence failure merit follow-up.
The durable-storage change runs the services image as nonroot; the hardened Compose profile
(read-only rootfs, `cap_drop: ALL`, `no-new-privileges`, tmpfs `/tmp`, digest-pinned base image) is
now committed but actual volume ownership on a running host remains unverified. Several of these
are now fixed: `pnpm ops` confirms by the
cluster's genesis hash, not its URL host (wrong-cluster operator guard); the maker fails closed when
its chain read is stale (chain-cache freshness); the keeper's in-memory journal is bounded and
poisoned on overflow; live Hermes ticks are domain-checked like history (S36); a graceful keeper
stop awaits in-flight proofs before its final save; and `fill_quote` is top-level only, with a real
CPI test (S1). Existing secret-file modes, Vercel upload exclusions and the rest need separate
evidence. No production exploit, leaked credential or unauthorized payout was established from
these hypotheses, and no payout/exit restriction was added to make an audit checklist pass.

Review-wide evidence: baseline verification passed 180 TypeScript, 12 Rust unit and 96 LiteSVM
tests. An isolated expanded invariant run exercised 51,200 steps; removing a terminal-state guard
was detected. The original program was rebuilt after the mutation experiment and its normal suite
passed. The final finding verification retains the unchanged 12,800-step invariant test. Checklist
verdicts include unresolved operational and provider assumptions; they are not formal proof or a
mainnet deployment approval. CLI installation and an earlier Anchor IDL build contacted dependency
services; vulnerability validation used only repository/local fixture infrastructure.

Completion: the nine finding-specific fixes are committed locally through `4d5a3c9`. Private
reconciliation preserves the original reviewers' verdicts and separately records remediation:
1,390 unique in-scope checklist items and 140 catalog vector IDs (134 distinct concepts after
duplicate-pair reconciliation), all with explicit verdicts. PARTIAL and feature/scope exclusions
remain visible; this is verdict coverage, not that many executed tests or a claim that all controls
pass. R-01 was independently discovered and lead-validated; its final patch was lead-verified,
not independently re-reviewed. Detailed evidence remains outside the repository.

Fresh completion checks passed: `pnpm check` (319 TypeScript, 12 Rust unit and 96 LiteSVM tests),
clippy, rustfmt and an offline-guarded production web build. The host ran Node 26.12.1, not the
specified Node 24; the web build emitted an engine warning. No deployment equivalence or Node 24
compatibility is inferred from that build.

Secret-scan correction: early pre-commit scans omitted the installed CLI's explicit `--staged`
flag and scanned zero bytes. They are not staged-diff verification. Subsequent full-history scans
covered those commits; WEB-02, A8-2 and A8-9 each passed an explicit staged scan. No push occurred.

### Review 7, 7 Oct 2026: from `42b2440`, transaction recovery and user journeys

Read the program's instructions, quote and Ed25519 handling, SDK, maker, keeper and web money
paths. Reproduced the findings with failing tests and browser checks against a local mock RPC;
also checked a real closed devnet cover read-only. No deployment or fund transfer was performed.

| ID | Severity | Area | Finding | Fix |
|---|---|---|---|---|
| A7-1 | Medium | sdk | A failed final status read, an evicted recent status, or a processed transaction could report expiry for a fill that later confirmed | `27993ab`: search transaction history at expiry; keep polling unknown and processed statuses |
| A7-2 | Medium | keeper | Deduplicating push feeds by publish time prevented retrying the same valid proof after a transient failure, or reconsidering it for a newly observed cover | `870c649`: reconsider every poll; retain the existing per-cover backoff and in-flight guard |
| A7-3 | Medium | sdk/web | Foreign program logs could spoof an outcome; an unrelated Ed25519 instruction could supply the wrong historical terms | `0b7044d`: execution-stack log attribution and the immediately preceding, locally bound signed quote (S30) |
| A7-4 | Medium | web | Editing terms during signing or confirmation hid the active purchase and allowed another quote race and fill | Preserve active purchase state; synchronously guard buys and quote requests; retire older quote races |
| A7-5 | Low | web | Failed balance reads became zero balances; failed closed-cover history reads became “No cover” | Distinguish missing accounts from RPC errors; wait for the first history read |
| A7-6 | Low | web | The cover lookup overflowed a 375 px screen and placed invalid-address feedback beside the fields | Bound header actions to the frame; put lookup errors on their own grid row |

Verification: 175 TypeScript tests, 12 Rust unit tests and 90 LiteSVM tests, including the unchanged
12,800-step invariant test; lint, types, clippy, rustfmt and secret scans. Browser checks reproduced
the purchase-edit race before the fix, then confirmed one simulated send and a receipt with the
original signed terms; checked the history-outage message and primary pages at phone, tablet and
desktop widths. The invalid-address form stays within 375 px and its error spans the form. The smoke script
now checks edits during a purchase; a new live purchase and validator end-to-end run were not run.

### Review 6, 6 Oct 2026: from `3b53fa5` (`77a955c`..`b889820`)

| ID | Severity | Area | Finding | Fix |
|---|---|---|---|---|
| A6-1 | Medium | program | `max_payout` had no upper bound: an admin value above 2^53 breaks the float64-exact premium math | `77a955c`: `max_payout ≤ 10M USDC`, in the spec and in `check_config` |
| A6-2 | Low | program | The Ed25519 parser accepted trailing bytes; a 228/230-byte message mislabelled its error | `77a955c`: exactly 341 bytes; `InvalidEd25519Instruction` |
| A6-3 | Low | jupiter | A borrow-rate snapshot above the current rate, or `maxLeverage` 0, showed a wrong liquidation price | `f2cda01`: fail closed with `RangeError` |
| A6-4 | Low | maker | An expo mismatch was checked after staleness/lag; payouts above i64 were 400 instead of `payout_too_large` | `c25c119`: feed first; payouts parse as u64 |
| A6-5 | Low | sdk | `verifyQuote` accepted any `0 < premium < payout` on any window | `1790761`: barrier, minimum payout and window bounds |
| A6-6 | Low | web | `/api/price` had no throttle; the cover lookup navigated on raw input; unknown feeds read as SOL | `677c9b3`: throttle, validated lookup, `marketOf` returns undefined |
| A6-7 | Low | keeper | The push-feed race was matched by one inline regex; the sweep backlog never surfaced in `ops status` | `b889820`: `isProofRace`, backlog in `ops status` with an hour threshold |

### Review 5, 3 Oct 2026: from `2be18d1`, and everything it touched

| ID | Severity | Area | Finding | Fix |
|---|---|---|---|---|
| A5-8 | High | web | Extension wallets pick the chain from the RPC URL; the relay at `/api/rpc` read as mainnet, so every transaction from Phantom, Solflare or Backpack went to mainnet and failed | `468cb4d`: the relay at `/api/rpc/<cluster>` |
| A5-1 | Medium | web | The RPC relay passed `getProgramAccounts` for any program to the keyed RPC: one scan of SPL Token could exhaust the key's quota | `76146bb`: Kiss scans only; a lower global cap |
| A5-2 | Medium | maker | Maker B priced every horizon with one-minute EWMA volatility, so after a quiet afternoon it sold a day of cover about 40× under the model | `eaefc9b`: σ over the horizon, reverting to the long-run σ (PRICING.md §5) |
| A5-3 | Medium | keeper | The public `/health` returned the last error unredacted, and a network error can quote a keyed RPC URL | `a6224d4` |
| A5-4 | Medium | keeper | A cover whose proof kept failing was retried on every Hermes tick, and each failed attempt left posted accounts holding the keeper's rent | `1617754`: backoff to 10 minutes; closes sent after a failure |
| A5-5 | Low | keeper | A touch the keeper didn't see live was lost unless someone proved it within grace | `1617754`: the sweep (PROTOCOL.md §9) |
| A5-6 | Low | web | "Open as a Blink" linked to dial.to, which answers 503 | `e94d2a7` |
| A5-7 | Low | web | A re-exported `revalidate` passed the dev server and failed `next build` | `e680194` |

### Review 4, 2 Oct 2026: the redesigned web app and the live site

| ID | Severity | Area | Finding | Fix |
|---|---|---|---|---|
| A4-1 | High | web | A fill that landed could be reported as failed: web3.js confirmed over a throttled WebSocket and timed out | `dea53c5`: confirm by polling the signature over HTTP |
| A4-2 | Medium | web | A failed read said an account was missing ("No cover at …") | `ba99e88`: "unreachable" kept apart from "missing" |
| A4-3 | Medium | web | With a Pyth key the price route read Hermes only, so a refusal left every page without a price | `5964da5`: fall back to the push feeds |
| A4-4 | Medium | web | Every visitor's reads went to the public devnet RPC, and web3.js retried each 429 five times | `b75328c`, `d13145f`: no client retry on polled reads; the server-side relay |
| A4-5 | Low | web | A failed poll waited its full interval, up to a minute, before retrying | `de06afc` |
| A4-6 | Low | web | A near-zero maker delta read as a hedge; bars animated `width` | `12f621a`, `423e206` |

### Review 3, 1 Oct 2026: `ce83bb3`..`10a3eef`, the first devnet deployment

| ID | Severity | Area | Finding | Fix |
|---|---|---|---|---|
| A3-1 | Medium | keeper | web3.js's `confirmTransaction` leaves a rejected promise unhandled on one RPC error, which ends a Node process | `9f03b93` |
| A3-2 | Medium | services | Network errors quote the request URL, and a provider's RPC URL carries its key | `cb92049`: logs redact it |
| A3-3 | Medium | ops | Two makers and the keeper polling the public devnet RPC drew hundreds of 429s in minutes | `606f48a`: subscriptions, slower fallback polls |
| A3-4 | Low | web | A spray of fresh addresses could drain the faucet's SOL float | `10a3eef`: bounded; the float is the ceiling |
| A3-5 | Low | keeper | A refresh from a lagging RPC node dropped covers the subscription had announced | `a23b149` |
| A3-6 | Low | sdk | `readKeypair` could repeat part of a malformed keypair file in its error | `9ad3ef5` |
| A3-7 | Low | web | A build without `NEXT_PUBLIC_SOLANA_CLUSTER` is devnet: a mainnet build that forgot it would label itself devnet and offer the burner wallet | Fixed (S31): a production build with a custom program, mint or RPC and no cluster, or an unknown cluster name, fails in `next.config.ts` |
| A3-8 | Medium | ops | `vercel` run from the repository root uploaded the directory, keys included | `7fa4c86`: `.vercelignore` |

### Review 2, 29 Sep 2026: `419cc2e`..`7686de6`, everything

| ID | Severity | Area | Finding | Fix |
|---|---|---|---|---|
| A2-1 | High | keeper | One failed proof in a batch made the keeper forget every cover in it, so a tripped buyer could miss the proof | `c59b306`: failed batches retried one by one |
| A2-2 | Medium | keeper | `/health` went 503 whenever a quiet devnet feed didn't move for a minute; a proof landing between reads looked like insolvency | `7979855` |
| A2-3 | Medium | maker | Behind a proxy the rate limiter keyed on a client-written `X-Forwarded-For` entry | `86fd43a`: the last entry |
| A2-4 | Medium | maker | The start delay came from an env copy of the Config's | `b041996`: read from the Config |
| A2-5 | Medium | web | A build whose USDC mint differed from the Config's failed every fill without saying why | `4f6e0fa` |
| A2-6 | Low | web | The Makers page drew `≥` even when the vault read short | `4f6e0fa` |
| A2-7 | Low | web | Settle reported success after a failed confirmation | `4f6e0fa` |
| A2-8 | Low | ops | Nothing outside the local stack could initialize, fund, pause or inspect a deployment | `7686de6`: `pnpm ops` |
| A2-9 | Medium | keeper | A new cover was watched only from the next poll, so a touch in its first seconds could go unproven | The keeper subscribes to new covers |

### Review 1, 27 Sep 2026: `562af45`..`7ae8ae0`, everything

| ID | Severity | Area | Finding | Fix |
|---|---|---|---|---|
| A1-1 | Medium | web | Offers rendered inside the trigger ladder: a click on Buy could move the trigger, and late answers showed beside terms they weren't signed for | `4170756` |
| A1-2 | Medium | maker | Quote validity and windows used the machine clock; the program uses the cluster's | `e174bf6` |
| A1-3 | Medium | protocol | A cluster clock lagging real time by more than the start delay lets a price from before the fill count | `09cbfba`: the `clock_lag` refusal |
| A1-4 | Medium | web | `/api/positions` wasn't throttled, so a spray of wallets could spend the mainnet RPC quota | `d143a69` (S27) |
| A1-5 | Low | web | API routes returned upstream error messages, which could carry a keyed URL | `7314ffe` |
| A1-6 | Low | keeper | Keyless proofs can miss a touch that lasts a single push-feed update | Mitigated with a Pyth key: Hermes and the sweep (A5-5) |
