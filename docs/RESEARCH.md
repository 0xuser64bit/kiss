# Research

The verified external facts Kiss depends on, with sources and the date they were checked. Labels:

- **CONFIRMED**: read in official docs or source code.
- **LIKELY**: strong inference, or a single secondary source.
- **UNKNOWN**: not found.
- **(verify)**: must be checked before code depends on it. The open ones are listed in §8.

Snapshot taken 26–27 Sep 2026. If a fact here turns out to be wrong, fix it in the same commit as the
code that found out, and add a row to [STATUS.md](STATUS.md) → Corrections.

---

## 1. Local toolchain (this machine, 27 Sep 2026)

| Tool | Version | Note |
|---|---|---|
| Node | v24.21.0 (nvm default) | Runs `.ts` directly (type stripping) |
| pnpm | 11.24.0 | Same as Airbag |
| Rust | 1.98.0 stable; platform tools `1.89.0-sbpf-solana-v1.52` present | |
| Solana CLI | 3.1.15 (Agave) | `solana config get`: devnet, `~/.config/solana/id.json` |
| anchor-cli / avm | 1.2.0 / 1.0.1 | Installed with `avm install 1.2.0 && avm use 1.2.0` (T-01, 27 Sep). Anchor 1.2 builds with platform tools v1.57 (fetched on the first build) and **SBPF v3 by default: build with `--arch v2`** (§3) |
| Surfpool | 1.2.1 | Local mainnet-fork validator, fetches accounts lazily |
| gitleaks | 8.30.1 | `gitleaks git . --redact` before every push |
| gh | 2.93.0 | Unauthenticated use only with owner approval |
| Python | 3.14.7 | Only for the golden-vector provenance scripts in PRICING.md and PROTOCOL.md |

---

## 2. Pyth

### The 26 Aug 2026 upgrade changes older assumptions

**CONFIRMED.**
- **Signing.** Pyth Core signing moved from Wormhole guardians (13/19) to 5 Pyth Pro "routers" with a
  3-of-5 quorum, same secp256k1 scheme.
- **API keys.** Hermes and Benchmarks now require `Authorization: Bearer $PYTH_API_KEY`, and are
  rate-limited to 10 requests per 10 seconds per IP.
- **New Hermes base URL.** `https://pyth.dourolabs.app/hermes` ("routes and response shapes are
  unchanged").
- **Program IDs.** The DAO upgraded the existing Solana programs in place, and new "upgraded" program
  IDs also exist. The price-feed program ID changed, so every sponsored push-feed account address
  changed with it.

Sources: [Preparing](https://docs.pyth.network/price-feeds/core/upgrade/preparing),
[How the upgrade works](https://docs.pyth.network/price-feeds/core/upgrade/how-it-works),
[Upgraded contracts](https://docs.pyth.network/price-feeds/core/upgrade/contracts),
[Historical data](https://docs.pyth.network/price-feeds/core/use-historical-price-data).

### Program IDs (same on mainnet and devnet)

**CONFIRMED** from the [SDK source](https://github.com/pyth-network/pyth-crosschain/blob/main/target_chains/solana/pyth_solana_receiver_sdk/src/lib.rs):

| Flavour | Receiver | Push oracle | Wormhole receiver |
|---|---|---|---|
| `pro-compatible` (SDK feature) | `rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp` | `pyt2F414BA6dPttK6RddPZUdHfapoBN24GL5wbrPCou` | `HDw2E7P8X1SkCyjvoGsfBGAVUutKcj874bXjHrpVYrVL` |
| legacy (default) | `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` | `pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT` | `HDwcJBJXjL9FpJ7UBsYBtaDjsBUhuLCUYoz3zr8SWWaQ` |

If the client posts through one receiver and the program was compiled for the other, Anchor's
`Account<PriceUpdateV2>` owner check fails. **Pick one flavour end to end** (ADR 0008, decided at
the M0 gate).

### Versions

**CONFIRMED** 26 Sep 2026:

| Package | Version | Note |
|---|---|---|
| `pyth-solana-receiver-sdk` (crate) | 2.0.0 (15 Jun 2026) | The repo workspace pins `anchor-lang = "1.0.2"`, `solana-program = "3"`. The docs page still says Anchor 0.28–0.31: **the docs lag the code**. |
| `@pythnetwork/pyth-solana-receiver` (npm) | 0.16.0 | **CONFIRMED (package source, 27 Sep):** exports `PRO_COMPATIBLE_RECEIVER_PROGRAM_ID`, `..._WORMHOLE_...` and `..._PUSH_ORACLE_...`, and its constructor takes all three, so the upgraded flavour works by passing them. Its ESM build fails under Node (a `solana-utils` deep import of `jito-ts` without a file extension): load the CommonJS build with `createRequire`. `jito-ts` 3.0.1 pins `@solana/web3.js` 1.77, whose `rpc-websockets` deep import breaks, so the workspace overrides it to 1.99.0. |
| `@pythnetwork/hermes-client` (npm) | 3.1.0 | |
| `pyth-lazer-solana-contract` (crate) | 0.8.0 | |

One integrator bumped to "pyth-solana-receiver-sdk 1.2.0 with pro-compatible, Anchor 0.32.1" and
switched to writing encoded VAAs in chunks, because "shorter upgraded Hermes payloads" broke a fixed
755-byte split ([gmx-solana PR #415](https://github.com/gmsol-labs/gmx-solana/pull/415)).

### How posting and verification work (code-level, CONFIRMED)

Source: [receiver lib.rs](https://github.com/pyth-network/pyth-crosschain/blob/main/target_chains/solana/programs/pyth-solana-receiver/src/lib.rs),
[price_update.rs](https://github.com/pyth-network/pyth-crosschain/blob/main/target_chains/solana/pyth_solana_receiver_sdk/src/price_update.rs).

- **`post_update`.**
  - Reads a Wormhole-owned `encoded_vaa` account that must be `Verified`, and always writes
    `verification_level: Full`.
  - Checks the data source and the Merkle proof, charges `single_update_fee`, and writes
    `posted_slot`.
  - **There is no publish-time or age check anywhere in posting.** An update for a past timestamp
    posts at `Full`.
- **`post_update_atomic`.**
  - Verifies signatures inline in one transaction.
  - Writes `Full` only if `signature_count >= quorum`, otherwise `Partial { num_signatures }`.
  - With 5 routers the quorum is 3 (`n/2 + 1`), so an atomic post with 3 signatures is probably
    `Full` after the upgrade. **LIKELY**, **(verify)**.
- **The account.**
  - Layout: `PriceUpdateV2 { write_authority: Pubkey, verification_level: VerificationLevel,
    price_message: PriceFeedMessage, posted_slot: u64 }`, `LEN = 134`.
  - `VerificationLevel` is `Partial { num_signatures: u8 }` (Borsh tag 0) or `Full` (tag 1).
  - `PriceFeedMessage` is `{ feed_id: [u8; 32], price: i64, conf: u64, exponent: i32, publish_time:
    i64, prev_publish_time: i64, ema_price: i64, ema_conf: u64 }`.
  - Anchor discriminator: `22f123639d7ef4cd`.
- **Readers.**
  - `get_price_unchecked(feed_id)` checks **only** the feed id: no level, no age.
  - `get_price_no_older_than*` checks age **relative to now**, which is useless for a historical
    proof. Kiss reads `price_message` directly and checks the level itself (PROTOCOL.md §4.6).
- **Update accounts.** Anyone can create one; only its `write_authority` can overwrite it;
  `reclaim_rent` closes it to the payer. The docs call these "ephemeral accounts … for a specific
  timestamp".
- **Signer-set expiry is the only time limit.** When the signer set rotates, the old set gets
  `expiration_time = now + guardian_set_ttl`. After that, updates it signed stop verifying. Updates
  signed by the current set verify indefinitely.
- **`post_twap_update`** exists (a TWAP between two messages). Kept for the v2 trip rule.

### Posting from TypeScript (CONFIRMED docs; details verify at M0)

`new PythSolanaReceiver({ connection, wallet })`
→ `receiver.newTransactionBuilder({ closeUpdateAccounts: true })`
→ `addPostPriceUpdates(priceUpdateData)` (Full) or `addPostPartiallyVerifiedPriceUpdates`
→ `addPriceConsumerInstructions(async (getPriceUpdateAccount) => [...])`
→ `buildVersionedTransactions({ computeUnitPriceMicroLamports })`
→ `provider.sendAll(...)`.

The docs say "Posting and verifying price updates currently requires multiple transactions on
Solana". Source: [Pyth Solana pull integration](https://docs.pyth.network/price-feeds/core/use-real-time-data/pull-integration/solana).

### Historical data

- **Benchmarks** (CONFIRMED). It exposes `/v1/updates/price/{timestamp}` and
  `/v1/updates/price/{timestamp}/{interval}` (interval ≤ 60 s), and is documented for "contract
  settlement for derivatives". **Base URL after the upgrade, verified 3 Oct 2026:**
  `https://benchmarks.pyth.network`, with the same `Authorization: Bearer` key as Hermes (401
  without it; `pyth.dourolabs.app/benchmarks` answers 404). The interval endpoint returns a JSON
  list with about one entry per second (65 for a 60 s interval), each `{binary, parsed}` like a
  Hermes update: the binary is a PNAU accumulator update (`504e4155`) that posts through the
  receiver and reads at `Full`, one entry carrying every requested feed. History went back at least
  7 days. The TradingView shim (`/v1/shims/tradingview/history`) answers 404 on that host. The
  keeper's sweep and `cli.ts prove --scan` use the interval endpoint; a touch proven this way on
  devnet: `2MrSbmFF…` (STATUS, 3 Oct).
- **Hermes** (LIKELY). `/v2/updates/price/{publish_time}` returns "the first update whose
  publish_time is >= the provided value".
- **How far back** signed updates are served: **UNKNOWN**.
- **Proving a touch**. To find the tick that crossed, scan Benchmarks one minute at a time. At the
  rate limit, a one-day window is 1,440 requests, about 24 minutes. Streaming live and posting on the
  first crossing is far better, and it's the keeper's primary path; the keeper scans only the
  seconds it didn't check live (PROTOCOL.md §9, sweep).

### Access and cost (CONFIRMED)

[Pyth plans](https://app.pyth.com/plans):
- **Free** ($0): "API Access: None".
- **Starter** ($500/month): API key, up to 1 s updates, crypto.
- **Pro** (from $2,500/month).

"Sign up at Pyth Terminal: a free trial is included" ([Preparing](https://docs.pyth.network/price-feeds/core/upgrade/preparing)).
Trial length: **UNKNOWN**. Keys must never ship to a browser: use a backend or the JWT flow
([Acquire API key](https://docs.pyth.network/price-feeds/pro/acquire-api-key)).

### Pyth Pro (formerly Lazer): the fallback verifier (CONFIRMED)

- **Accounts.** Program `pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt` on mainnet, devnet and
  testnet (same ID). Storage `3rdJbqfnagQ4yx9HXJViD4zc4xpiSqmFsKpPuSCQVyQL`, treasury
  `Gx4MBPb1vqZLJajZmsKLg8fGw9ErhoKsR8LeKcCKFyak`.
- **Verification.** A `VerifyMessage` CPI with an Ed25519 instruction that "must be explicitly
  included in the transaction and cannot be invoked cross-program".
- **Payloads.** Carry `timestamp_us`. Streams: `wss://pyth-lazer-{0,1,2}.dourolabs.app/v1/stream`.
  A History API exists; whether it returns *signed* payloads is **UNKNOWN**.

Sources: [Pyth Pro SVM](https://docs.pyth.network/price-feeds/pro/integrate-as-consumer/svm),
[docs.rs](https://docs.rs/pyth-lazer-solana-contract/latest/pyth_lazer_solana_contract/).

### Sponsored push feeds (CONFIRMED, measured 27 Sep 2026)

Shard-0 PDAs `[shard u16 LE, feed id]` of the push-oracle program; the accounts are ordinary
`PriceUpdateV2`s owned by the receiver, at `Full`. The docs' "55 seconds heartbeat / 0.5% price
deviation" holds only for some of them:

| Cluster | Flavour | SOL/USD account | Cadence (sampled) |
|---|---|---|---|
| mainnet | pro-compatible | `7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE` | every 5 s (20 s sample, gaps 5/5/5/5) |
| mainnet | legacy | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` | ~53 s |
| devnet | both | same addresses | ~320 s (3 min sample, BTC/USD too) |

BTC/USD: `APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5` (pro-compatible),
`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` (legacy). ETH/USD:
`7odryi4WfoMFHtv2eubdMgP1pqQMmdiXSK1N2tqZ2nRH` (pro-compatible),
`42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC` (legacy); both read at `Full` with exponent −8 on
devnet and mainnet (3 Oct 2026).

What that means for Kiss:
- **Makers and the web app read spot keylessly** from the mainnet pro-compatible push feeds (same
  Pyth price on every cluster). Measured live: quotes priced at a price age of ~1–7 s.
- **A push-feed account is a valid proof** on its own cluster whenever its current contents trip a
  cover, so the keeper can prove without posting. On devnet that samples only every ~5 minutes, so
  real-time proofs on devnet still need Hermes and the API key.
- The devnet public RPC (`api.devnet.solana.com`) timed out on every `getAccountInfo` on 27 Sep
  while `getSlot` and `getBalance` worked; `solana-devnet.api.onfinality.io/public` served the
  reads. Use a provider RPC for anything that must work.

### Feed IDs

| Feed | ID | Status |
|---|---|---|
| Crypto.SOL/USD | `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` | CONFIRMED ([Pyth insights](https://pyth.network/price-feeds/crypto-sol-usd), integrations) |
| Crypto.BTC/USD | `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43` | CONFIRMED (Pyth docs examples) |
| Crypto.ETH/USD | `0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace` | CONFIRMED: the push feeds above carry this id at `Full`, exponent −8 (3 Oct 2026) |

Pyth Core feed IDs differ from Pyth Pro feed IDs. The exponent (expected −8 for both) must be read
from live updates **(verify)**.

### Best practice we adopt

The Pyth docs ([Best practices](https://docs.pyth.network/price-feeds/core/best-practices)):
- Treat a wide confidence interval as a reason to be conservative.
- Anyone posting can "choose any price update that satisfies these constraints". This adverse
  selection is exactly the semantics a touch contract wants; it would be wrong for settlement at a
  single instant.

---

## 3. Anchor, the Solana runtime and tooling

- **Anchor** (CONFIRMED, [changelog](https://www.anchor-lang.com/docs/updates/changelog),
  [crates.io](https://crates.io/crates/anchor-lang)).
  - `anchor-lang` 1.2.0 (4 Sep 2026); npm `@anchor-lang/core` 1.2.0. `@coral-xyz/anchor` stopped at
    0.32.1, so tutorials that import it are stale.
  - 1.0 moved to Solana 3.x crates, integrated Program Metadata for IDLs, removed the dependency on
    the external `solana` CLI, made LiteSVM the default test template, and "removed program account
    info from CPI context".
  - A 2.0.0-rc.1 exists: don't use it.
- **SBPF version** (CONFIRMED 27 Sep 2026, `solana feature status -u mainnet-beta` and feature-account
  balances on devnet).
  - SBPFv1 (`JE86Wk…`) is active on mainnet since epoch 809, SBPFv2 (`F6UVKh…`) since epoch 825; both
    feature accounts exist on devnet.
  - SBPFv3 (`BUwGLeF3Lxyfv1J1wY8biFHBB2hrk2QhbNftQf3VV3cC`, SIMD-0178/0179/0189) is **inactive** on
    mainnet and absent on devnet.
  - Anchor 1.2 builds `--arch v3` by default. Neither cluster can deploy that, and LiteSVM 0.10 refuses
    to load it (`InvalidAccountData`). Kiss builds with `anchor build --arch v2` (`pnpm program:build`).
- **Solana crates** (verify at T-07). In 3.x, import paths moved (for example the Ed25519 program id
  and the instructions-sysvar helpers). Check the installed crate sources, not examples.
- **Rent fell** (CONFIRMED by live RPC on mainnet and devnet, 26 Sep: 5,080 lamports/byte). The docs
  still say 6,960. Program rent:

  | ELF size | Rent |
  |---|---|
  | 300 KB | ≈ 1.52 SOL |
  | 400 KB | ≈ 2.03 SOL |
  | 500 KB | ≈ 2.54 SOL (≈ 5.08 SOL with 2× max-len) |

  A `Cover` account (189 bytes) costs ≈ 0.00161 SOL. SIMD-0437 cuts rent further in November, after
  the deadline. Upgrades that grow the binary need `solana program extend`.
- **No historical state** (CONFIRMED). A program sees only the current state of the accounts passed
  in; no sysvar exposes past state, and SlotHashes is too large to read on-chain. Anything resolved
  from raw on-chain state can be manipulated atomically, in one transaction or a Jito bundle of up to
  5. Kiss resolves from signed oracle updates only.
- **Faucets** (CONFIRMED/LIKELY).
  - Devnet USDC comes from [faucet.circle.com](https://developers.circle.com/w3s/developer-console-faucet):
    mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, 6 decimals, per-request cap **(verify)**.
  - faucet.solana.com allows about 2 requests per 8 hours anonymously; more with GitHub sign-in.
- **Blinks** (CONFIRMED). Render on dial.to. X unfurl needs manual Dialect registry approval.
  `@solana/actions` is stale (Nov 2024). Stretch only.
- **Squads v4** (CONFIRMED). `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` is on devnet.
- **npm versions** (26 Sep):
  - `@solana/web3.js` 1.99.0
  - `@solana/kit` 8.3.0
  - `lightweight-charts` 5.2.1
  - `@solana/spl-token` 0.4.x
- **Surfpool** (installed). A mainnet-fork local validator. It should let us post real Pyth updates
  and read real Jupiter accounts locally with no faucet limits **(verify at M0)**.

---

## 4. Jupiter Perps (read-only integration)

**CONFIRMED** unless marked. Sources:
[Position account docs](https://developers.jup.ag/docs/perps/position-account),
[community IDL and examples](https://github.com/julianfssen/jupiter-perps-anchor-idl-parsing)
(community-maintained; its README says to ask Jupiter on Discord for official answers).

- **Constants.**
  - Program `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`; JLP pool
    `5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq`.
  - Custodies: SOL `7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz`, ETH
    `AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn`, BTC
    `5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm`, USDC
    `G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa`, USDT
    `4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk`.
  - Doves oracle program `DoVEsk76QybCEHQGzkvYPWLQu9gzNoZZZt3TPiL597e`.
- **Position PDA.** `["position", wallet, pool, custody, collateralCustody, [side]]`, with side `1`
  long and `2` short.
  - Longs are collateralized in the custody token itself (SOL long → SOL custody).
  - Shorts are collateralized in USDC or USDT.
  - That makes 9 possible positions per wallet, matching "nine positions available at one time".
- **`Position` fields.**
  - `owner`, `pool`, `custody`, `collateralCustody`
  - `openTime: i64`, `updateTime: i64`
  - `side: Side` (`None | Long | Short`)
  - `price: u64` (entry)
  - `sizeUsd: u64`, `collateralUsd: u64`
  - `realisedPnlUsd: i64`
  - `cumulativeInterestSnapshot: u128`
  - `lockedAmount: u64`, `bump: u8`
  - Discriminator `aabc8fe47a40f7d0` (sha256 of `account:Position`). **CONFIRMED 27 Sep** on live
    accounts, which are **216 bytes**: the IDL's 210 bytes are a prefix and decode correctly
    (575,400 SOL-custody Position accounts exist, most closed with `sizeUsd` 0).
- **`Custody`** (CONFIRMED 27 Sep, all five live custodies): discriminator `01b830515d833f91`;
  `decimals` at byte 104; `pricing.tradeImpactFeeScalar` at 151; `pricing.maxLeverage` at 175
  (5,000,000 = 500x in BPS); `fundingRateState.cumulativeInterestRate` (u128) at 262;
  `decreasePositionBps` at 304 (6, Jupiter's 0.06%).
- **Liquidation price** (reference: [get-liquidation-price.ts](https://github.com/julianfssen/jupiter-perps-anchor-idl-parsing/blob/main/src/examples/get-liquidation-price.ts)):
  ```
  priceImpactFeeBps = ceil(sizeUsd * BPS_POWER / custody.pricing.tradeImpactFeeScalar)
  closeFeeUsd       = sizeUsd * (custody.decreasePositionBps + priceImpactFeeBps) / BPS_POWER
  borrowFeeUsd      = (collateralCustody.fundingRateState.cumulativeInterestRate
                        - position.cumulativeInterestSnapshot) * sizeUsd / RATE_POWER
  maxLossUsd        = sizeUsd * BPS_POWER / custody.pricing.maxLeverage + closeFeeUsd + borrowFeeUsd
  maxPriceDiff      = |maxLossUsd - collateralUsd| * price / sizeUsd
  long:  liq = maxLossUsd <= collateralUsd ? price - maxPriceDiff : price + maxPriceDiff
  short: mirrored
  ```
  `BPS_POWER` = 10,000 and `RATE_POWER` = 10^9 (CONFIRMED, the reference's `constants.ts`); the
  `PricingParams` layout is in the `Custody` bullet above. `packages/jupiter` matches an independent
  Python implementation of this formula exactly on two live positions (a 40x long, a 2x short).
- **Borrow fees move the liquidation price over time.** Jupiter charges a utilization-based hourly
  borrow fee, not trader-to-trader funding ([Jupiter docs](https://docs.jup.ag/user-docs/trade/perps)),
  so the liquidation price drifts toward the mark over a long window.
- **Oracle.** Jupiter's primary oracle is Edge (Chaos Labs), with Chainlink and Pyth as verification
  or fallback. A Pyth-only trigger can't match the venue exactly, hence the trigger buffer (PRICING.md
  §6).
- **Request model.** Positions change through `PositionRequest`s executed by Jupiter keepers.
  "Instant" instructions need Jupiter's `keeper` and `apiKeeper` co-signers. Reading is all we need.
- **No official devnet** (LIKELY). `devnet.jup.ag` doesn't resolve. Read mainnet (server-side RPC),
  or Surfpool locally.

---

## 5. Other venues

- **Phoenix Perpetuals.**
  - Private beta with invite codes. The Rise SDK (TS/Rust) came out in April 2026 with typed CPI
    (including a deposit).
  - The read-only Hawkeye program exposes margin and liquidation price on-chain, **mainnet only**.
  - Equity perps listed 28–29 Jul 2026. The Foundation's Frontier Traders competition (22 Sep –
    11 Nov) runs on Phoenix and Solflare.
  - Stretch integration only. Sources: [Phoenix on-chain programs](https://docs.phoenix.trade/sdk/on-chain-programs.md),
    [Rise](https://docs.phoenix.trade/sdk/rise),
    [Frontier Traders](https://solanacompass.com/news/frontier-traders-season-1-opens-with-1m-in-perps-rewards-on-phoenix-and-solflare).
- **Drift → Velocity.**
  - Drift was exploited for about $285M on 1 Apr 2026. Two of five Security Council signers
    pre-signed malicious transactions using durable nonces
    ([BlockSec](https://blocksec.com/blog/drift-protocol-incident-multisig-governance-compromise-via-durable-nonce-exploitation)).
  - It rebranded to Velocity on 1 Jul 2026 with a fresh program. The SDK is stale.
  - Don't build on it.
- **Pacifica.** Off-chain matching, API only. Not integrable on-chain.

---

## 6. The hackathon

Sources: the [hackathon page](https://hackathons.solana.com/hackathons/perps-and-prediction-markets)
(raw payload fetched 26 Sep 2026), [How it works](https://hackathons.solana.com/how-it-works), and
[Stocklana](https://hackathons.solana.com/hackathons/stocklana) (same platform).

- **Stored dates.** `submission_deadline` 2026-10-09T00:00Z; `judging_deadline` 2026-10-23T00:00Z.
  `launch_date: null`, `rules: null`, status "scheduled".
- **Registrations.** 284, with 0 submissions. Stocklana had 1,167 registrations and 597 submissions.
- **Prizes.** One main track, $50k / $30k / $20k. OrbitFlare's free RPC is the only bounty
  ("free for one week from the start", "Nothing to judge here"). Sponsors can still add bounties;
  builders may pick up to 3 sponsor tracks.
- **Judges.** Chosen by the Solana Foundation, scoring 1–10.
- **Stocklana precedents.**
  - Criterion: "could this be a real app that people will actually use?"
  - Sponsor notes: "Working code on mainnet beats slides" (Meteora); "How central Pyth data is to the
    product" (Pyth).
  - Its real cutoff became "Friday 4:00pm ET", with a 14-day window despite the "one week" tagline.
- **Submission.** At least one link; pitch video ≤ 3 min, technical video ≤ 5 min, live demo on
  devnet or mainnet, all optional. Edits allowed until close; late entries rejected.
- **Eligibility.** "Original work … Open-source components are fine if you say so."
- **The schedule has slipped once.** Solana Compass reported a Sep 18 launch and a Sep 25 deadline.
- **Colosseum World's Fair.** Builds until 12 Oct. Solana track 10 × $10k; $250k accelerator path
  ([colosseum.com/worldsfair](https://colosseum.com/worldsfair)). Double-submission rules not checked.
- **What the Foundation says it wants.** "Build Fully Onchain Perps"
  ([solana.com/news/build-onchain-perps](https://solana.com/news/build-onchain-perps)) asks for:
  - fully on-chain execution;
  - "Real Price Discovery" via "order books or RFQ systems rather than pool-based pricing";
  - Solana-first revenue;
  - open, verifiable core contracts.

  Its listed opportunities include "RFQ with competing makers", vaults, structured products and
  trading interfaces.

---

## 7. Market evidence behind the product claims

| Claim | Evidence |
|---|---|
| Nobody on Solana sells liquidation protection | Solflare perps: "no liquidation protection beyond user stops" ([Solflare](https://www.solflare.com/perps/)); stops are "not guarantees"; no liquidation-cover or guaranteed-stop product found on Solana or Hyperliquid (search, 26 Sep; absence of evidence) |
| CEX "protection" is promotional | CoinW's up-to-500k USDT/month refund pool ([PR Newswire](https://www.prnewswire.co.uk/news-releases/coinw-unveils-industry-first-futures-protection-programinstant-refunds-designed-to-safeguard-traders-302458723.html)); Nexus Mutual covers protocol failure, not trading losses |
| Liquidations are large and sudden | 10–11 Oct 2025: $3.21B liquidated in 60 s; SOL briefly fell over 40% ([CoinGecko](https://www.coingecko.com/learn/october-10-crypto-crash-explained)) |
| Touch contracts have proven demand | Polymarket "What price will Bitcoin hit in March 2026": $99.6M ([Polymarket](https://polymarket.com/event/what-price-will-bitcoin-hit-in-march-2026)); August 2026: $28.4M |
| Incumbent touch/up-down resolution is weak | Touch markets resolve on Binance BTC/USDT 1-minute highs ([rules](https://polymarket.com/event/what-price-will-bitcoin-hit-september-21-27-2026)); up/down markets moved to a Chainlink TWAP on 7 Aug 2026 after an estimated $8.2M of last-second manipulation ([Genfinity](https://genfinity.io/2026/08/12/chainlink-twap-data-streams-polymarket-crypto-markets/), single secondary source) |
| Leverage on binaries leaves bad debt | "any leverage L > 1 creates account shortfalls at adverse resolution"; leverage decay cut pooled drawdown by only 5.1% ([arXiv 2605.10400](https://arxiv.org/abs/2605.10400)); Perp v1's vAMM took over $2M of bad debt ([wesl.ee](https://wesl.ee/The_Problem_With_vAMM_Perpetuals/)) |
| Full collateral is the robust design | Hyperliquid HIP-4 outcome markets: "zero leverage and zero liquidation risk" ([HIP-4 docs](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-4-outcome-markets)) |
| Solana is losing perps flow | About 1% of global perps volume and open interest in Q2 2026 ([Galaxy via Solana Compass](https://solanacompass.com/news/galaxy-research-solana-held-dex-1-for-seven-consecutive-quarters-as-rwas-crossed-3-billion)); Phantom routes perps to Hyperliquid |
| Competing makers are the accepted model | Jupiter Forecast quotes 15-minute BTC markets through several competing prop AMMs ([Solana Compass](https://solanacompass.com/news/jupiter-launches-forecast-solanas-first-native-prediction-market-with-multi-market-maker-quoting)) |
| One-touch options barely exist on-chain | The only precedent found is a 2022 OTC trade ([Business Wire](https://www.businesswire.com/news/home/20220822005199/en)) |

---

## 8. Open questions for M0 (verify)

Answer these in T-01 to T-05, record the answer here with the date and source, and tick them off in
STATUS.md.

1. Does a router-signed update posted through the `@pythnetwork/pyth-solana-receiver` flow reach
   `Full` on **devnet**? With which receiver flavour?
   **Answered 1 Oct (CONFIRMED, devnet transactions).** Yes, through `pro-compatible`
   (`rec2HHDD…`): `@pythnetwork/pyth-solana-receiver` 0.16.0's `addPostPriceUpdates`, given the
   receiver, Wormhole and push-oracle ids of that flavour, posts a Hermes update (encoded VAA, verify,
   `post_update`) that reads back at `Full` (`cli.ts post --latest`: posts `2KacyUCz…`,
   `2fmyGhwR…`). The SDK's 721-byte VAA split and 5-signature trim fit the upgraded payloads.
2. Does an update fetched for a timestamp at least 30 minutes old (Benchmarks, or Hermes by
   timestamp) post and read at `Full`? What is the Benchmarks base URL now?
   **Answered 1 Oct (CONFIRMED, devnet transactions).** Yes: Hermes
   `/v2/updates/price/{unix}` returned the update published at exactly the asked second (60 minutes
   back), and it posted and read at `Full` (`cli.ts post --at`: posts `5DT2j3m2…`, `389YX9Gq…`).
   Benchmarks wasn't needed, so its base URL stays unconfirmed.
3. Do `anchor-lang` 1.2.0, `pyth-solana-receiver-sdk` 2.0.0 (with and without `pro-compatible`) and a
   Solana-3-compatible `litesvm` resolve in one workspace?
   **Answered 27 Sep (CONFIRMED, `cargo tree`).** Yes: `anchor-lang` and `anchor-spl` 1.2.0,
   `pyth-solana-receiver-sdk` 2.0.0 with `pro-compatible`, and `litesvm` 0.10.0 (the version Anchor
   1.2's own LiteSVM template pins) resolve with a single `anchor-lang`. Some Solana crates appear in
   two majors (`solana-instruction` 3.5.1 and 4.0.0): 3.x re-exports the 4.x types, so they unify.
   LiteSVM verifies Ed25519 instructions only with its `precompiles` feature.
4. What does one proof cost (lamports, transactions, compute units), and how long from Hermes tick
   to confirmed `prove_touch`?
   **Answered 1 Oct (CONFIRMED, devnet).** Three transactions: the encoded VAA is written and
   verified in two (86,635 and 23,698 CU), and the third posts the update, proves and closes both
   accounts (42,615 CU; `post_update` 19,046, `prove_touch` 18,795). About 48,000 lamports of fees,
   no rent kept. From Pyth's publish time to the proof on chain about 4 s (5.8 s to the keeper's
   confirmation), with a Hermes stream event about every second (ADR 0008).
5. The SOL/USD and BTC/USD exponents (−8?) and the typical conf/price in bps, to set `max_conf_bps`.
   **Answered 27 Sep (CONFIRMED, mainnet push feeds).** Both exponents are −8. conf/price was 1.7
   and 2.7 bps for SOL/USD and 1.5 and 1.8 bps for BTC/USD (the two flavours), so the devnet
   `max_conf_bps` of 50 filters only outliers.
6. The Pyth API trial length, and whether it covers 23 Oct.
   **Partly answered 1 Oct.** The owner's key works for `latest`, by-timestamp and the stream (about
   one event a second per connection). No rate-limit headers came back, and nothing was throttled
   at our volume (three streams and occasional requests). The key's expiry is the owner's to check
   (O-1).
7. Can Surfpool post a real Pyth update and serve Jupiter accounts locally?
   **Not needed.** Local runs write push-feed accounts in the receiver's layout instead
   (`scripts/local-stack.ts`), and the web app reads Jupiter from mainnet.
8. The Circle devnet USDC faucet's per-request cap; decide Circle USDC vs a tUSDC test mint for devnet.
   **Decided 1 Oct (owner): tUSDC**, `DL1xgagZwvqrYQdtoDvs6Jikovk42ip6ZyoqReAciqRb`, with the app's
   faucet (SECURITY.md S28). The Circle cap was never measured.
9. The Solana 3.x import paths for the Ed25519 program id and `load_instruction_at_checked` /
   `load_current_index_checked`.
   **Answered 27 Sep (CONFIRMED, crate source).** `anchor-lang` 1.2 doesn't re-export them. Use
   `solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked, ID}` from the
   `solana-instructions-sysvar` 3.0.1 crate, and `solana_sdk_ids::ed25519_program::ID` from
   `solana-sdk-ids` 3.1.0. Both are already in the tree through `anchor-lang`.
10. Does LiteSVM create a `ProgramData` account for programs added in tests (needed by `initialize`'s
    upgrade-authority check)?
    **Answered 27 Sep (CONFIRMED, litesvm 0.10.0 source).** `add_program` uses the upgradeable loader
    and writes `ProgramData { slot, upgrade_authority_address: None }`. The test harness writes the
    admin into bytes 12..45 (option tag, then the key). Separately, LiteSVM treats the Ed25519
    program as a precompile, and verifies it, only with its `precompiles` feature.
