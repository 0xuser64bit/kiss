# AGENTS.md

Operating manual for coding agents on Kiss. Claude Code loads it through `CLAUDE.md`. Kiss
moves money: every rule here exists because breaking it can lose a trader's or a maker's USDC.

## Read first, every session

1. **[docs/STATUS.md](docs/STATUS.md).** Where we are, the backlog, gates, and what's waiting on the
   owner. The SessionStart hook prints its "Now" block.
2. **[docs/BRIEF.md](docs/BRIEF.md).** The product, scope, milestones and gates. The source of truth
   for *what* and *why*.
3. **The spec for the area you're touching.**
   - [PROTOCOL.md](docs/PROTOCOL.md): the program, quote format, RFQ API and keeper (normative).
   - [PRICING.md](docs/PRICING.md): the math and its golden vectors (normative).
   - [SECURITY.md](docs/SECURITY.md): threats → controls → tests.
   - [ARCHITECTURE.md](docs/ARCHITECTURE.md): components, flows, layout.
   - [adr/](docs/adr/): the decisions.
4. **[docs/RESEARCH.md](docs/RESEARCH.md)** before relying on any external fact about Pyth, Anchor,
   Jupiter or Solana. Anything marked (verify) is unconfirmed.

**When documents disagree**, the precedence is PROTOCOL.md > PRICING.md > SECURITY.md > ADRs >
BRIEF.md > ARCHITECTURE.md > the rest. Code never silently diverges from a spec: change the spec
first, in the same commit as the code, and log it in STATUS.md → Corrections.

## Commands

Keep this block in sync with `package.json`.

```bash
pnpm install
pnpm check            # lint + typecheck + test + program:test (CI also runs audit, gitleaks, build:web)
pnpm lint             # biome check .
pnpm format           # biome check --write .
pnpm typecheck        # tsc over the workspace, then over apps/web
pnpm test             # vitest run (TypeScript)
pnpm program:build    # anchor build --arch v2, then copy the IDL into packages/sdk
pnpm program:test     # program:build && cargo test -p kiss (LiteSVM, including the invariant test)
pnpm dev:maker        # apps/maker as A on :8787 (MAKER_NAME=B MAKER_PORT=8788 for B)
pnpm dev:keeper       # apps/keeper on :8790, against $SOLANA_RPC_URL
pnpm e2e:local        # the whole system on an offline Surfpool: race, fill, proof, expiry, I1 each step
pnpm dev:local        # a long-running local stack for the web app; writes apps/web/.env.local
pnpm ops status       # a deployment's Config and I1; also init, deposit, withdraw, pause, resume,
                      # create-mint, mint, and arm (a demo pair to watch resolve)
                      # (sends to a non-local cluster only with --yes, and only with the owner's yes)
pnpm smoke [url]      # a real purchase through the live web app in headless Chrome (--market ETH)
pnpm dev:web          # apps/web on :3000
pnpm build:web        # next build
pnpm audit --prod     # fails on any advisory not assessed in pnpm-workspace.yaml (SECURITY.md S26)
gitleaks git . --redact              # secret scan over the history (before every push)
gitleaks git . --redact --pre-commit # secret scan over uncommitted changes
```

`pnpm e2e:devnet` (the M2 gate) doesn't exist yet: T-21 writes it after the devnet deploy, and a
real touch on devnet needs Hermes (O-1), since devnet's push feeds move every ~5 minutes.

Scripts run with `node --env-file-if-exists=.env <file>.ts`. Node 24 runs TypeScript directly.

## This machine

- **Node** v24.21.0 via nvm; **pnpm** 11.24.0.
- **Rust** 1.98.0 (the repository pins 1.89.0 in `rust-toolchain.toml`); **Solana CLI** 3.1.15
  (Agave, from the `stable` channel; 3.1.15 was never tagged, so CI pins 3.1.14).
- **anchor-cli** 1.2.0 (via avm; T-01 done). It builds with platform tools v1.57.
- **Surfpool** 1.2.1; **gitleaks** 8.30.1; **python3** 3.14 (only for the golden-vector provenance
  scripts).
- **Solana CLI config.** `solana config get` points at devnet with `~/.config/solana/id.json`,
  which is the devnet deployer and upgrade authority.
- **Keypair files.** Never read or print one. Use `solana-keygen pubkey <path>` to get an address.

## The session loop (`/next` runs it)

1. **Orient.** Read STATUS "Now". Take the first backlog row whose dependencies are done, or the one
   the owner named. If it needs an owner item (O-n), **stop and ask** with the exact steps.
2. **Read the spec sections** the row cites. If the spec is wrong, ambiguous or silent, fix it or
   ask. Never improvise money logic in code.
3. **Write the failing test first**, from the spec: golden vectors, every listed rejection case,
   exact boundary values.
4. **Implement the smallest change that passes**, matching the surrounding code.
5. **Run `/check`.** Everything green, nothing skipped, no assertion weakened.
6. **Update STATUS.md** (the row, its evidence, Now), then **commit**.
7. **Gates are stop points.** Fill in the gate table and stop for the owner.

## Invariants: never weaken one to make a test pass

1. **Full collateral.** A cover exists only when its whole payout sits in the vault:
   `vault ≥ Σ Maker.free + Σ Armed payout`, exactly `==` in tests.
2. **One transition per cover.** Armed → Tripped (the buyer is paid `payout`) or Armed → Expired
   (the maker is credited `payout`). Never both, never twice.
3. **Payouts go only to a USDC account owned by `cover.buyer`.** Maker credits go only to the Maker
   PDA of `cover.maker`.
4. **A proof counts only if all of these hold:**
   - verification level `Full`;
   - `feed_id` and exponent equal the cover's;
   - `window_start ≤ publish_time ≤ window_end`;
   - `conf/price ≤` the cover's `max_conf_bps`;
   - the price is at or beyond the barrier;
   - it is submitted by `window_end + grace`.

   Never use `get_price_no_older_than*` for proofs.
5. **`window_start` = fill time + start delay.** Nothing published before the fill can trip a cover.
6. **Quotes enter only through an Ed25519 instruction directly before `fill_quote`:**
   - exactly one signature;
   - all three instruction indices `0xFFFF`;
   - bounds-checked offsets;
   - a 229-byte message;
   - domain, program, mint, maker, buyer and nonce all bound.

   The signed bytes are the quote; no quote term ever arrives as an instruction argument.
7. **Money moves only through the protocol.** The admin can pause fills and tune new covers, nothing
   more. Only a maker's authority moves its free balance. Escrow leaves the vault only through
   `prove_touch` (to the buyer) or `settle_expired` (to the maker's free balance).
8. **On-chain code:**
   - checked arithmetic; no floats;
   - no `unwrap`, `expect`, `panic!` or `unsafe`;
   - every `UncheckedAccount` has a `/// CHECK:` naming its check;
   - struct field order is spec: the byte offsets are used by `memcmp` filters.
9. **Off-chain code:**
   - decode the signed message, never trust a quote's JSON;
   - `bigint` for u64 and i64;
   - never log a secret;
   - the Pyth API key and RPC keys stay server-side.
10. **Needs the owner's explicit yes in chat, per action:**
    - a deploy to any cluster;
    - any mainnet transaction;
    - moving SOL or USDC between wallets;
    - `git push`;
    - adding a dependency.

## Conventions

### Rust and Anchor (`programs/`)

- **Toolchain.** Anchor 1.2 on Solana 3.x crates. Import paths moved from older examples, so check
  the installed crate source under `~/.cargo/registry/src/` rather than guessing.
- **Layout.** One file per instruction in `src/instructions/`. State in `state.rs`, errors in
  `errors.rs`, the codec in `quote.rs`, Ed25519 parsing in `ed25519.rs` as pure functions with unit
  tests.
- **Checks.** Run them in the order PROTOCOL.md lists. Use `require!` / `require_keys_eq!` with the
  specific `KissError`. Put constraints in `#[derive(Accounts)]`, not in handler code.
- **Tests.** LiteSVM, in Rust. Assert the exact error. Test boundaries at the exact second and the
  exact unit.
- **Release profile.** `overflow-checks = true`.

### TypeScript (`packages/`, `apps/`, `spike/`, `scripts/`)

These are the Airbag conventions, ADR 0001.
- **Type rules.** Strict, erasable syntax only: no enums (use `as const` objects), no namespaces, no
  parameter properties. Import local files with the `.ts` extension. No `any`.
- **Packages.** They export `src/*.ts`; there's no build step. `packages/pricing` stays pure: no I/O,
  no dependencies.
- **Stdlib first.** `node:crypto` for Ed25519 signing, `node:http`, global `fetch` and `WebSocket`.
  Add a dependency only when the standard library genuinely can't, and ask first.
- **Amounts.** Token amounts are `bigint` in code and decimal strings in JSON.
- **Tests.** Golden vectors are asserted at the tolerances PRICING.md states. Use fast-check for
  properties.
- **Services.** Stateless and restart-safe (ADR 0010). They log JSON lines and expose `/health`.

### Web (`apps/web`)

- **Next.js 16 ships its own docs** in `apps/web/node_modules/next/dist/docs/`. Read them before
  using an API; conventions changed after your training data.
- **Styling.** CSS custom properties, no Tailwind (ADR 0011). Tabular figures for every number. Label
  each number's source: mainnet position, devnet cover, or model.
- **Secrets** live only in route handlers. `NEXT_PUBLIC_*` values are public.
- **Check every UI change in a browser** (the built-in browser pane, or Playwright) before calling it
  done, and say what you checked.

### Docs

- **A doc that turns out wrong** is fixed in the same commit, with a Corrections row in STATUS.md.
- **Decisions** get a new ADR; records aren't rewritten. The one exception is ADR 0008 going from
  Proposed to Accepted, once, at the M0 gate.
- **Never claim something is verified that isn't.**

## Gotchas

Details and sources are in docs/RESEARCH.md.

- **Pyth changed on 26 Aug 2026.**
  - Routers now sign (3-of-5), and Hermes and Benchmarks need `Authorization: Bearer $PYTH_API_KEY`.
  - Hermes moved to `https://pyth.dourolabs.app/hermes`.
  - There are **two receiver program-ID flavours**. The program's `Account<PriceUpdateV2>` owner and
    the client's posting flow must use the same one (ADR 0008).
- **Pyth's docs lag its code.** They still say Anchor 0.28–0.31 while the crate uses Anchor 1.0.2.
  Trust the crate source.
- **Pyth read helpers.** `get_price_no_older_than*` measures age from *now*, so it's useless for a
  historical proof. `get_price_unchecked` skips the verification level. Read `price_message` and
  check the level explicitly.
- **The Ed25519 precompile verifies whatever its offsets point at, even in other instructions.** The
  `0xFFFF` rule is the defence, and the offset-redirection test proves it.
- **Programs can't read past state.** Anything resolved from raw on-chain state can be manipulated in
  one transaction or a Jito bundle. Kiss resolves only from signed oracle updates.
- **Anchor 1.x.** The TypeScript package is `@anchor-lang/core`, not `@coral-xyz/anchor`. Most
  examples online target 0.29–0.31.
- **Build the program as SBPF v2.** Anchor 1.2 defaults to `--arch v3`, which is inactive on devnet
  and mainnet (27 Sep 2026) and which LiteSVM 0.10 won't load. `pnpm program:build` passes
  `--arch v2`; never run a bare `anchor build` for anything you'll test or deploy.
- **Rent is 5,080 lamports/byte** (live RPC). The docs still say 6,960.
- **Jupiter Perps** is mainnet-only. The liquidation price isn't stored, so compute it (RESEARCH.md
  §4). Borrow fees move it over time, and Jupiter's primary oracle is Edge by Chaos Labs, not Pyth.
- **Devnet faucets are rate-limited.** Iterate on LiteSVM and Surfpool, not devnet.
- **OrbitFlare's free RPC** lasts one week from launch. Nothing that must work during judging (until
  23 Oct) may depend on it.
- **Node doesn't strip types under `node_modules`.** Keep workspace packages under `packages/`.
- **Wallets may add instructions.** Confirm that nothing lands between Ed25519 and `fill_quote`
  (ADR 0007).

## Claude Code

- **Subagents** (`.claude/agents/`):

  | Agent | Scope |
  |---|---|
  | `program-engineer` | `programs/` |
  | `offchain-engineer` | `packages/`, `apps/maker`, `apps/keeper`, `spike/`, `scripts/` |
  | `web-engineer` | `apps/web` |
  | `security-auditor` | Read-only review of the money path |
  | `researcher` | Verifies external facts; writes only to RESEARCH.md |

  Give a subagent the backlog row, the spec sections and the acceptance checks. The lead session owns
  the result, so read the diff.
- **Skills:**
  - `/next [T-nn]`: one backlog item to a verified commit.
  - `/check`: the full verification table.
  - `/audit [scope]`: a security pass, recorded in STATUS.md.
  - `/status`: the end-of-session update.
- **Hooks.** The SessionStart hook prints STATUS "Now", recent commits and uncommitted changes.
- **Permissions.** `.claude/settings.json` allows routine build, test, read and git work. Deploys,
  transfers, dependency changes and pushes ask first. Secrets and keypairs can't be read.
- **Plan mode** before any change to PROTOCOL.md or a new ADR.
- **UI checks** use the built-in browser pane.

## Commits and secrets

- **Commits.**
  - Small, with a conventional prefix and the area as scope: `feat(program):`, `test(program):`,
    `fix(sdk):`, `feat(pricing):`, `feat(maker):`, `feat(keeper):`, `feat(web):`, `docs(adr):`,
    `ci:`, `chore:`.
  - The body says what was verified.
  - **No co-author trailer** (the owner's convention, carried over from Airbag).
  - The history is judged, so commit after every green step.
- **Secret scan.** Run `gitleaks git . --redact` before every push. A public test vector that looks
  like a key gets an inline `gitleaks:allow` with a comment saying what it is.
- **No secrets, keys or private notes in the repository, ever.** `.env` and `.keys/` are gitignored,
  and `.env.example` is the template. Back up `target/deploy/kiss-keypair.json` outside the repo
  before the first deploy.
