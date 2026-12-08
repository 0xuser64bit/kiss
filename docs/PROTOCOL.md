# Protocol

The normative spec for the `kiss` program, the quote wire format, the maker RFQ API and the
keeper. Code matches this document. If it can't, change this document first, in the same commit as
the code, and write an ADR if the change is a design decision.

Sections: 1 Terms · 2 Constants · 3 Accounts · 4 Instructions · 5 Invariants · 6 Quote wire format ·
7 Transaction shapes · 8 Maker RFQ API · 9 Keeper · 10 Errors · Appendix A: golden-vector provenance

---

## 1. Terms

Use these names in code, UI copy and docs.

| Term | Meaning | Code |
|---|---|---|
| Cover | One fully collateralized one-touch contract between a buyer and a maker. Marketing may say "a kiss". | `Cover` |
| Buyer | The wallet that pays the premium and is paid if the cover trips. | `buyer` |
| Maker | A liquidity provider identified by its authority key. The same key signs quotes, deposits and withdraws. | `Maker`, `maker` = authority pubkey |
| Free balance | Maker USDC in the vault that backs no cover. | `Maker.free` |
| Quote | 229 bytes signed by the maker with Ed25519: the only source of a cover's terms. | `Quote` |
| Feed | A Pyth Core price feed, by its 32-byte id. | `feed_id` |
| Barrier | The trigger, in the feed's fixed point (`barrier × 10^expo` dollars). The UI calls it the **trigger price**. | `barrier`, `expo` |
| Direction | `Down` trips at price ≤ barrier (covers a long). `Up` trips at price ≥ barrier (covers a short). | `Direction` |
| Window | `[window_start, window_end]`, unix seconds, both ends inclusive. `window_start` = fill time + start delay. | |
| Grace | Seconds after `window_end` during which proofs are still accepted; afterwards only settlement. | `grace_secs` |
| Proof | A Pyth `PriceUpdateV2` account at `Full` whose price message trips the cover. | `price_update` |
| Prover | Whoever submits a proof. Our keeper, the buyer, anyone. | |
| Payout | USDC the buyer receives if the cover trips (6 decimals, base units). | `payout` |
| Premium | USDC the buyer pays at fill; it joins the escrow. | `premium` |
| Armed / Tripped / Expired | The cover's states. Tripped and Expired are terminal. | `CoverStatus` |

---

## 2. Constants

| Name | Value | Why |
|---|---|---|
| `QUOTE_DOMAIN` | `b"KISS_QUOTE_00001"` (16 bytes) | Domain separation and version. A format change bumps the trailing counter. |
| `QUOTE_LEN` | 229 | §6.1 |
| `MIN_WINDOW_SECS` | 60 | `window_end − window_start ≥ 60` (the app offers ten minutes to seven days) |
| `MAX_WINDOW_SECS` | 2,592,000 (30 days) | `window_end − now ≤` this |
| `MIN_PAYOUT` | 1,000,000 (1 USDC) | No dust covers |
| `BPS` | 10,000 | |
| Seeds | `b"config"`, `b"vault"`, `b"maker"`, `b"cover"` | §3 |
| Ed25519 program | `Ed25519SigVerify111111111111111111111111111` | Take it from the Solana crate; verify the path |
| Instructions sysvar | `Sysvar1nstructions1111111111111111111111111` | |
| Pyth receiver | From `PriceUpdateV2`'s `Owner` impl in `pyth-solana-receiver-sdk`, with the flavour ADR 0008 chose | Never hard-code it a second time |

**Config bounds, enforced by `initialize` and `update_config`:**
- `max_conf_bps` in 1..=1,000
- `start_delay_secs` in 0..=60
- `grace_secs` in 60..=86,400
- `MIN_PAYOUT ≤ max_payout ≤ 10,000,000 USDC` (10,000,000,000,000 base units: premiums are
  computed in float64, exact only below 2^53)

**Values at `initialize`:**
- devnet: `max_payout` = 1,000 USDC, `max_conf_bps` = 50, `start_delay_secs` = 3, `grace_secs` = 600.
- Mainnet canary: `max_payout` = 10 USDC, other values the same.

---

## 3. Accounts

Borsh (Anchor `#[account]`), no padding. Declare fields **in exactly this order**: the byte offsets
are part of the spec, because the keeper and the web app filter on them with `memcmp`. Use
`#[derive(InitSpace)]` for space. Anchor's default discriminators are shown below; verify them
against the generated IDL.

### 3.1 `Config`: PDA `[b"config"]`, 125 bytes, discriminator `9b0caae01efacc82`

| Offset | Field | Type | Notes |
|---|---|---|---|
| 8 | `admin` | Pubkey | Pause and tune; never moves funds (ADR 0012) |
| 40 | `usdc_mint` | Pubkey | Fixed at `initialize` |
| 72 | `vault` | Pubkey | The vault token account |
| 104 | `max_payout` | u64 | |
| 112 | `max_conf_bps` | u16 | Copied into each cover at fill |
| 114 | `start_delay_secs` | u32 | |
| 118 | `grace_secs` | u32 | Copied into each cover at fill |
| 122 | `paused` | bool | Blocks `fill_quote` only |
| 123 | `bump` | u8 | |
| 124 | `vault_bump` | u8 | |

### 3.2 Vault: token-account PDA `[b"vault"]`

Mint = `Config.usdc_mint`; authority = the Config PDA. It holds every maker's free balance and every
armed cover's payout.

### 3.3 `Maker`: PDA `[b"maker", authority]`, 49 bytes, discriminator `1fffe83d261cbd93`

| Offset | Field | Type | Notes |
|---|---|---|---|
| 8 | `authority` | Pubkey | Signs quotes, deposits, withdraws |
| 40 | `free` | u64 | USDC base units |
| 48 | `bump` | u8 | |

### 3.4 `Cover`: PDA `[b"cover", maker authority, nonce as u64 little-endian]`, 189 bytes, discriminator `689da0c16885e44a`

| Offset | Field | Type | Written |
|---|---|---|---|
| 8 | `maker` | Pubkey | fill |
| 40 | `buyer` | Pubkey | fill |
| 72 | `feed_id` | [u8; 32] | fill |
| 104 | `direction` | `Direction` (u8: Down 0, Up 1) | fill |
| 105 | `barrier` | i64 | fill |
| 113 | `expo` | i32 | fill |
| 117 | `window_start` | i64 | fill |
| 125 | `window_end` | i64 | fill |
| 133 | `grace_secs` | u32 | fill (from Config) |
| 137 | `max_conf_bps` | u16 | fill (from Config) |
| 139 | `payout` | u64 | fill |
| 147 | `premium` | u64 | fill |
| 155 | `nonce` | u64 | fill |
| 163 | `status` | `CoverStatus` (u8: Armed 0, Tripped 1, Expired 2) | fill, prove, settle |
| 164 | `trip_price` | i64 | prove |
| 172 | `trip_conf` | u64 | prove |
| 180 | `trip_publish_time` | i64 | prove |
| 188 | `bump` | u8 | fill |

- **Rent.** The buyer pays it: 0.00161036 SOL (devnet, 3 Oct 2026), and gets it back with
  `close_cover` (§4.8).
- **Lifetime.** A cover lives until its buyer closes it, which is possible only once it is Tripped or
  Expired and past `window_end + grace` (ADR 0017). While it lives, the PDA is the replay protection
  for its nonce; after `window_end` no quote with that window can fill again (§4.8).
- **`memcmp` filters.** Armed covers: `dataSize 189`, discriminator at 0, `[0]` at 163. By buyer:
  offset 40. By maker: offset 8. By feed: offset 72.

---

## 4. Instructions

Every instruction lists its accounts in order with their constraints, then its checks **in the
order they run**, each with its error, then its effects and required tests. A rejection test asserts
the specific error, never just "fails". All arithmetic is checked (`MathOverflow`); nothing uses
floats.

The mint is `Account<Mint>`, token accounts are `Account<TokenAccount>` and `token_program` is
`Program<Token>`: classic SPL Token only, never Token-2022 (ADR 0014). Anchor checks account
constraints before the handler runs, in its own order (seeds before `has_one`), so a constraint error
can precede the numbered checks.

### 4.1 `initialize(args: InitializeArgs)`

`InitializeArgs { max_payout: u64, max_conf_bps: u16, start_delay_secs: u32, grace_secs: u32 }`

| Account | Constraints |
|---|---|
| `admin` | `Signer`, mut; payer; must be the program's upgrade authority |
| `config` | `init`, seeds `[b"config"]`, payer `admin` |
| `usdc_mint` | `Account<Mint>` (SPL Token) |
| `vault` | `init`, seeds `[b"vault"]`, `token::mint = usdc_mint`, `token::authority = config` |
| `program` | `Program<Kiss>`; `program.programdata_address()? == Some(program_data.key())` → `NotUpgradeAuthority` |
| `program_data` | `Account<ProgramData>`; `upgrade_authority_address == Some(admin.key())` → `NotUpgradeAuthority` |
| `token_program` | `Program<Token>` |
| `system_program` | `Program<System>` |

**Checks.** Every argument is within the §2 bounds → `InvalidConfig`.

**Effects.** Writes `Config`: `admin`, `usdc_mint`, `vault`, the arguments, `paused = false`, and the
bumps.

**Why the upgrade-authority gate:** without it, anyone could initialize first with their own mint.

**Tests.**
- A signer that isn't the upgrade authority → `NotUpgradeAuthority`.
- A second `initialize` fails (the account already exists).
- Each bound at its edge passes, and one step past it → `InvalidConfig`.
- Happy path: every field is set.

The harness needs the program deployed as upgradeable, so that a `ProgramData` account exists.
LiteSVM 0.10 creates one with no upgrade authority; the harness writes the admin into it
(RESEARCH.md §2).

### 4.2 `update_config(args: UpdateConfigArgs)`

`UpdateConfigArgs` has one `Option` per knob: `max_payout: Option<u64>`, `max_conf_bps: Option<u16>`,
`start_delay_secs: Option<u32>`, `grace_secs: Option<u32>`, `paused: Option<bool>`. There is no
admin rotation in the MVP.

| Account | Constraints |
|---|---|
| `admin` | `Signer` |
| `config` | mut, seeds `[b"config"]`, `has_one = admin` → `Unauthorized` |

**Checks.** Each provided value is within the §2 bounds → `InvalidConfig`.

**Effects.** Sets the provided fields. Existing covers keep the grace and confidence limit they were
filled with. Logs the resulting config in one line:
`config max_payout=… max_conf_bps=… start_delay_secs=… grace_secs=… paused=…`.

**Tests.**
- Non-admin → `Unauthorized`.
- Bounds, as in §4.1.
- `paused = true` blocks `fill_quote` and doesn't block `maker_withdraw`, `prove_touch` or
  `settle_expired`.
- Changing `grace_secs` doesn't change an existing cover's `grace_secs`.

### 4.3 `maker_deposit(amount: u64)`

| Account | Constraints |
|---|---|
| `authority` | `Signer`, mut; payer |
| `config` | seeds `[b"config"]` |
| `maker` | `init_if_needed`, seeds `[b"maker", authority]`, payer `authority` |
| `authority_usdc` | mut; `token::mint = usdc_mint`, `token::authority = authority` |
| `vault` | mut; `address = config.vault` |
| `usdc_mint` | `address = config.usdc_mint` |
| `token_program`, `system_program` | |

**Checks.** `amount > 0` → `InvalidAmount`.

**Effects.**
1. `transfer_checked(authority_usdc → vault, amount)`, signed by `authority`.
2. On first use, set `maker.authority` and `maker.bump`.
3. `maker.free += amount`.

Allowed while paused.

**Tests.**
- Zero → `InvalidAmount`.
- A token account of the wrong mint is rejected.
- A deposit creates the `Maker` account.
- A second deposit adds to `free`.
- Works while paused.

### 4.4 `maker_withdraw(amount: u64)`

| Account | Constraints |
|---|---|
| `authority` | `Signer` |
| `config` | seeds `[b"config"]` |
| `maker` | mut, seeds `[b"maker", maker.authority]`, bump `maker.bump`, `has_one = authority` → `Unauthorized`. Seeds from the stored authority, so a foreign signer reaches `has_one` |
| `authority_usdc` | mut; `token::mint = usdc_mint`, `token::authority = authority` |
| `vault` | mut; `address = config.vault` |
| `usdc_mint` | `address = config.usdc_mint` |
| `token_program` | |

**Checks.**
1. `amount > 0` → `InvalidAmount`.
2. `amount ≤ maker.free` → `InsufficientFree`.

**Effects.**
1. `maker.free −= amount`.
2. `transfer_checked(vault → authority_usdc, amount)`, signed by the Config PDA.

Allowed while paused: funds are never trapped by a pause.

**Tests.**
- Withdrawing exactly `free` passes; one more unit → `InsufficientFree`.
- Another signer can't withdraw a maker's balance.
- Works while paused.
- `free` never backs covers: after a fill, withdrawing all of `free` leaves every armed payout in the
  vault.

### 4.5 `fill_quote(nonce: u64)`

The cover's terms come **only** from the Ed25519 instruction immediately before this one (§6.3).
`nonce` is an argument only so Anchor can derive the `Cover` address, and it must equal the signed
nonce.

| Account | Constraints |
|---|---|
| `buyer` | `Signer`, mut; payer of the cover's rent and the premium |
| `config` | seeds `[b"config"]` |
| `maker` | mut, seeds `[b"maker", maker.authority]`, bump `maker.bump` |
| `cover` | `init`, seeds `[b"cover", maker.authority, nonce.to_le_bytes()]`, payer `buyer`, space `8 + Cover::INIT_SPACE`. Reusing a nonce fails here: this is the replay protection. |
| `buyer_usdc` | mut; `token::mint = usdc_mint`, `token::authority = buyer` |
| `vault` | mut; `address = config.vault` |
| `usdc_mint` | `address = config.usdc_mint` |
| `instructions` | `UncheckedAccount`, `address = sysvar::instructions::ID`. The address constraint is the check. |
| `token_program`, `system_program` | |

**Checks**, in order:
1. `!config.paused` → `Paused`.
2. The instruction at `current_index − 1` exists and its program id is the Ed25519 program →
   `MissingEd25519Instruction`.
3. Parse it per §6.3 → `InvalidEd25519Instruction`.
4. `message.len() == QUOTE_LEN` and the message Borsh-decodes to a `Quote` → `QuoteMalformed`.
5. Bindings:
   - `quote.domain == QUOTE_DOMAIN` → `QuoteDomain`
   - `quote.program_id == crate::ID` → `QuoteProgram`
   - `quote.usdc_mint == config.usdc_mint` → `QuoteMint`
   - the Ed25519 public key == `quote.maker` == `maker.authority` → `QuoteMaker`
   - `quote.nonce == nonce` → `QuoteNonce`
   - `quote.buyer == buyer.key()` → `QuoteBuyer`
6. `now = Clock::get()?.unix_timestamp`; `now ≤ quote.valid_until` → `QuoteExpired`.
7. The window:
   - `window_start = now + config.start_delay_secs`
   - `quote.window_end − window_start ≥ MIN_WINDOW_SECS` → `WindowTooShort`
   - `quote.window_end − now ≤ MAX_WINDOW_SECS` → `WindowTooLong`
8. `quote.barrier > 0` → `InvalidBarrier`.
9. Amounts:
   - `MIN_PAYOUT ≤ quote.payout ≤ config.max_payout` → `PayoutOutOfRange`
   - `0 < quote.premium < quote.payout` → `InvalidPremium`
10. `collateral = payout − premium`; `maker.free ≥ collateral` → `InsufficientFree`.

**Effects.**
1. `maker.free −= collateral`.
2. `transfer_checked(buyer_usdc → vault, premium)`, signed by `buyer`.
3. Write `cover`:
   - `maker`, `buyer`, `feed_id`, `direction`, `barrier`, `expo`, `window_end`, `payout`, `premium`,
     `nonce` from the quote
   - `window_start` as computed in check 7
   - `grace_secs` and `max_conf_bps` from Config
   - `status = Armed`, `trip_* = 0`, `bump`
4. Log: `fill cover=<address> maker=<pubkey> buyer=<pubkey> payout=<u64> premium=<u64> window=<start>..<end>`.

**Tests.**
- **Happy path:**
  - Balances: buyer −premium, vault +premium, `maker.free` −(payout − premium).
  - Every cover field.
  - The golden vector's message decodes to the §6.4 fields.
- **Rejections, one test each:**
  - Paused.
  - No Ed25519 instruction.
  - The Ed25519 instruction is not immediately before `fill_quote` (another instruction between).
  - `num_signatures = 2`.
  - Each of the three instruction-index fields ≠ `0xFFFF`, pointing at another instruction that
    carries a validly signed quote. This is the offset-redirection attack.
  - An out-of-bounds offset.
  - Message length 228 and 230 (a 340/342-byte instruction → `InvalidEd25519Instruction`).
  - Trailing bytes on the Ed25519 instruction → `InvalidEd25519Instruction`.
  - Direction byte 2.
  - Wrong domain.
  - Wrong program id.
  - Wrong mint (a quote for another deployment).
  - Signed by a key other than `quote.maker`.
  - `maker` account of another authority.
  - Nonce argument ≠ signed nonce.
  - A different buyer submits the quote (a copier front-running).
  - `now = valid_until` passes; `valid_until + 1` → `QuoteExpired`.
  - Window exactly `MIN_WINDOW_SECS` passes, one second less → `WindowTooShort`.
  - Window over 30 days → `WindowTooLong`.
  - Barrier 0 and −1.
  - Payout `MIN_PAYOUT − 1` and `max_payout + 1`.
  - Premium 0 and premium = payout.
  - `free` exactly equal to the collateral passes, one unit less → `InsufficientFree`.
  - The same quote filled twice fails the second time.
  - A corrupted signature fails the transaction in the precompile.

### 4.6 `prove_touch()`

Permissionless. Anyone can call it; the payout always goes to the buyer.

| Account | Constraints |
|---|---|
| `cover` | mut, `Account<Cover>` |
| `price_update` | `Account<PriceUpdateV2>`: Anchor's owner check against the receiver in the ADR 0008 flavour is the first defence |
| `config` | seeds `[b"config"]` (the vault's authority) |
| `vault` | mut; `address = config.vault` |
| `buyer_usdc` | mut; `token::mint = usdc_mint`, `token::authority = cover.buyer`: any USDC account the buyer owns |
| `usdc_mint` | `address = config.usdc_mint` |
| `token_program` | |

**Checks**, in order. `m = price_update.price_message`.
1. `cover.status == Armed` → `NotArmed`.
2. `now ≤ cover.window_end + cover.grace_secs` → `ProofTooLate`.
3. `price_update.verification_level` is `VerificationLevel::Full` → `NotFullyVerified`.
4. `m.feed_id == cover.feed_id` → `FeedMismatch`; `m.exponent == cover.expo` → `ExponentMismatch`.
5. `cover.window_start ≤ m.publish_time ≤ cover.window_end` → `OutsideWindow`.
6. `m.price > 0` → `InvalidPrice`, then
   `(m.conf as u128) × 10,000 ≤ (cover.max_conf_bps as u128) × (m.price as u128)` →
   `ConfidenceTooWide`.
7. Direction: `Down` needs `m.price ≤ cover.barrier`; `Up` needs `m.price ≥ cover.barrier` →
   `NotCrossed`.

**Effects.**
1. `status = Tripped`.
2. `trip_price = m.price`, `trip_conf = m.conf`, `trip_publish_time = m.publish_time`.
3. `transfer_checked(vault → buyer_usdc, payout)`, signed by the Config PDA.
4. Log: `tripped cover=<address> price=<i64> conf=<u64> expo=<i32> publish_time=<i64>`.

**Don't** use `get_price_no_older_than*`: its age check is relative to *now*, and a valid proof can be
older than any sensible max age (ADR 0005). **Don't** rely on `get_price_unchecked` alone either: it
skips the verification level.

**Tests.**
- **Happy paths:**
  - `Down` and `Up`.
  - A price exactly at the barrier trips.
  - `publish_time == window_start` trips; `publish_time == window_end` trips.
  - A proof at exactly `window_end + grace` passes.
  - One `PriceUpdateV2` proves three covers in one transaction.
- **Rejections:**
  - `publish_time` one second either side of the window → `OutsideWindow`.
  - A proof one second after `window_end + grace` → `ProofTooLate`.
  - `Partial { num_signatures: 3 }` → `NotFullyVerified`.
  - Wrong feed; wrong exponent.
  - conf at the limit passes, one unit more → `ConfidenceTooWide`.
  - Price 0 and −1 → `InvalidPrice`.
  - Price one unit on the wrong side → `NotCrossed`.
  - A second proof, and a proof after settlement → `NotArmed`.
  - `buyer_usdc` owned by someone else is rejected.
  - A `PriceUpdateV2`-shaped account owned by another program is rejected.

### 4.7 `settle_expired()`

Permissionless.

| Account | Constraints |
|---|---|
| `cover` | mut, `Account<Cover>` |
| `maker` | mut, seeds `[b"maker", cover.maker]`, bump `maker.bump` |

**Checks.**
1. `cover.status == Armed` → `NotArmed`.
2. `now > cover.window_end + cover.grace_secs` → `GraceNotElapsed`.

**Effects.**
1. `maker.free += payout`.
2. `status = Expired`.
3. Log: `expired cover=<address>`.

**Tests.**
- At exactly `window_end + grace` → `GraceNotElapsed`; one second later passes.
- The wrong maker account is rejected by seeds.
- Settling twice, or after a trip → `NotArmed`.

### 4.8 `close_cover()`

The buyer closes a settled cover and takes its rent back (ADR 0017).

| Account | Constraints |
|---|---|
| `buyer` | `Signer`, mut; receives the rent |
| `cover` | mut, `Account<Cover>`, `has_one = buyer` → `Unauthorized`, `close = buyer` |

**Checks.**
1. `cover.status != Armed` → `CoverArmed`.
2. `now > cover.window_end + cover.grace_secs` → `GraceNotElapsed`.

**Effects.** The account's lamports go to the buyer and its data is cleared (Anchor's `close`). Log:
`closed cover=<address>`.

**Historical reconstruction.** After closure, a newly maker-signed future quote may reuse the
same nonce and PDA; it is a different lifetime, not a replay of the expired signed bytes. The SDK
reconstructs only the latest fill's lifetime from successful transactions supplied newest-first
in total execution order, preserving log order within each transaction. Earlier trips, expiries
and closes cannot resolve that fill. Duplicate transactions, conflicting outcomes, a close without
its terminal event, or ambiguous multiple matching fill instructions fail closed. A reader needs
history through that latest fill; incomplete or unordered input is not an authenticated receipt.

**Why it is safe.** A Tripped or Expired cover holds no escrow, so I1 is unchanged. After
`window_end`, `fill_quote` rejects any quote with that `window_end` (`WindowTooShort`, since
`window_end − (now + start delay) < 60`), so the freed address can't be armed again by the old
signed quote, whatever its `valid_until`. Only the buyer can close: the account is the public record.

**Tests.**
- A Tripped cover and an Expired cover close after the deadline: the buyer receives exactly the
  account's lamports and the account is gone.
- An Armed cover, even past its deadline → `CoverArmed`.
- At exactly `window_end + grace` → `GraceNotElapsed`; one second later passes.
- Another signer → `Unauthorized`.
- The same signed quote filled again after the close fails.
- A second close fails (the account no longer exists).

---

## 5. Invariants

The property test (`programs/kiss/tests/program/invariants.rs`) drives seeded random sequences of deposit, withdraw, fill, prove, settle,
close and clock warps: at least 10,000 steps over at least 50 seeds. After every step it asserts:

| # | Invariant |
|---|---|
| I1 | **Solvency.** `vault.amount == Σ Maker.free + Σ payout of Armed covers`. In tests it's `==`. On-chain monitoring uses `≥`, because anyone can send USDC to the vault. |
| I2 | **One transition.** A cover moves from Armed to exactly one terminal state, exactly once. |
| I3 | **Right party, right amount.** The buyer receives exactly `payout` if and only if the cover is Tripped. The maker's `free` gains exactly `payout` if and only if it's Expired. |
| I4 | **`Maker.free` moves only four ways.** Deposit (+), withdraw (−), fill (−(payout − premium)), settle (+payout). |
| I5 | **Terms are fixed at fill.** Every `Cover` field except `status` and `trip_*` is written once. |
| I6 | **Time partition.** For any cover, the instants when `prove_touch` can succeed and the instants when `settle_expired` can succeed never overlap. |

---

## 6. Quote wire format

### 6.1 Layout

Borsh, little-endian, no padding, 229 bytes.

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | `domain` | [u8; 16] | `KISS_QUOTE_00001` in ASCII |
| 16 | `program_id` | Pubkey | The Kiss program |
| 48 | `usdc_mint` | Pubkey | Binds the quote to one deployment and cluster |
| 80 | `maker` | Pubkey | Maker authority = the signing key |
| 112 | `buyer` | Pubkey | Only this wallet can fill |
| 144 | `feed_id` | [u8; 32] | Pyth Core feed id |
| 176 | `direction` | u8 | 0 = Down, 1 = Up |
| 177 | `barrier` | i64 | The feed's fixed point |
| 185 | `expo` | i32 | Must equal the proving update's exponent |
| 189 | `window_end` | i64 | Unix seconds |
| 197 | `payout` | u64 | USDC base units |
| 205 | `premium` | u64 | USDC base units |
| 213 | `valid_until` | i64 | Unix seconds; the last second the quote can be filled |
| 221 | `nonce` | u64 | Random per quote |

### 6.2 Rules

- **Encoding and signing.** Makers encode with the SDK encoder (`packages/sdk`) and sign the raw 229
  bytes with Ed25519 (RFC 8032, no prehash, no wrapping).
- **`valid_until`.** Our makers set the cluster's now + `MAKER_QUOTE_TTL_SECS` (10 s). The cluster's
  now is the `Clock` sysvar, tracked as an offset from the machine clock and refreshed every 5 s.
  `fill_quote` checks `valid_until` against that clock, so a quote dated by the machine clock would
  be shortened or stretched by the cluster's drift (a local Surfpool validator runs about 5 s ahead).
- **`nonce`.** 64 random bits per quote. A collision only wastes the quote: the fill fails at `init`.
- **Barrier.** Converted from a decimal price string to the feed's fixed point exactly. A price with
  more decimals than the exponent allows is rejected, never rounded.
- **One fill per quote.** The Cover PDA guarantees it.

### 6.3 How the program reads it: Ed25519 instruction introspection

The client puts an Ed25519-program instruction **immediately before** `fill_quote`, built exactly
like `@solana/web3.js` `Ed25519Program.createInstructionWithPublicKey({ publicKey, message,
signature })`. Its data, for one signature (341 bytes):

| Bytes | Field | Required |
|---|---|---|
| 0 | `num_signatures` | `1` |
| 1 | padding | `0` |
| 2..4 | `signature_offset` (u16 LE) | in bounds (web3.js: 48) |
| 4..6 | `signature_instruction_index` | `0xFFFF` |
| 6..8 | `public_key_offset` | in bounds (web3.js: 16) |
| 8..10 | `public_key_instruction_index` | `0xFFFF` |
| 10..12 | `message_data_offset` | in bounds (web3.js: 112) |
| 12..14 | `message_data_size` | `229` (the instruction is exactly 341 bytes, else `InvalidEd25519Instruction`) |
| 14..16 | `message_instruction_index` | `0xFFFF` |
| 16..48 | public key | |
| 48..112 | signature | |
| 112..341 | message | |

The instruction must be exactly 341 bytes: trailing bytes are rejected, so what the program
reads is exactly what the precompile verified.

The Ed25519 precompile verifies whatever the offsets point at, **including bytes in other
instructions**. If any index isn't `0xFFFF` ("this instruction"), an attacker can have the precompile
verify a genuine signature elsewhere in the transaction while our program reads different bytes. So:

1. Reject any index other than `0xFFFF`.
2. Bounds-check every offset and length against this instruction's data.
3. Read the public key and the message from this instruction's data.

**Top-level only.** `fill_quote` must be a top-level transaction instruction
(`get_stack_height() == 1`), else `FillNotTopLevel`. The instructions sysvar's "current index" is the
*top-level* instruction's index, so under CPI it no longer points at the instruction being executed:
`load_current_index_checked − 1` would resolve against the outer transaction's instruction list, not
the CPI's, and the "directly before" guarantee breaks. Requiring top level keeps the guarantee exact
and is what the web app and CLI already do; no in-tree caller fills through CPI.

The precompile has already verified the signature, or the transaction wouldn't be executing.
Implement the parser as pure functions in `ed25519.rs`, with unit tests on the golden bytes and each
malformed variant.

### 6.4 Golden vector

Reproducible with the Appendix A script; every implementation must match it byte for byte.

- **Maker key.** The public test key `Keypair.fromSeed(new Uint8Array(32).fill(1))`:
  `AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9`.
- **Buyer.** The public key from the seed of 32 bytes of `0x02`:
  `9hSR6S7WPtxmTojgo6GG3k4yDPecgJY292j7xrsUGWBu`.
- **`program_id`.** 32 bytes of `0x11` (base58 `29d2S7vB453rNYFdR5Ycwt7y9haRT5fwVwL9zTmBhfV2`), a
  placeholder.
- **`usdc_mint`.** Circle devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.
- **`feed_id`.** SOL/USD.
- **The other fields.**
  - `direction` Down, `barrier` 18,320,000,000 at `expo` −8 ($183.20).
  - `window_end` 1,791,504,000 (2026-10-09T00:00:00Z).
  - `payout` 100,000,000, `premium` 522,238 (PRICING.md golden P1).
  - `valid_until` 1,791,417,610, `nonce` 42.

```
message (229 bytes, hex):
4b4953535f51554f54455f30303030311111111111111111111111111111111111111111111111111111111111111111
3b442cb3912157f13a933d0134282d032b5ffecd01a2dbf1b7790608df002ea78a88e3dd7409f195fd52db2d3cba5d72
ca6709bf1d94121bf3748801b40f6f5c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394
ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d000004f54304000000f8ffffff802ec8
6a0000000000e1f50500000000fef70700000000000addc66a000000002a00000000000000

message sha256: 3cd85f454b9a37ee4c90563ed8021fa3d4924fbbd4f34df37495daa190a5f3ac

signature (64 bytes, hex; Ed25519 is deterministic, so this is exact):
80ae2ff3fc6d4e309af711f25ad1970031355db8b1d394268bb2348cfad6ad37
9b2b11e0f3cb62093e760e08269135dd02ca5d1c19c8d5715cfe9a779c484106

Ed25519 instruction data: 341 bytes
  header (16 bytes, hex): 01003000ffff1000ffff7000e500ffff
  then public key (32) · signature (64) · message (229)
  sha256: c8aced5a3eb0110459d4276d74796fb420c0baef6701558ecc1e2df7ce65ba15
```

The message hex is one 458-character string; it's wrapped above for reading.

Field by field:

| Field | Hex |
|---|---|
| `domain` | `4b4953535f51554f54455f3030303031` |
| `program_id` | `11` × 32 |
| `usdc_mint` | `3b442cb3912157f13a933d0134282d032b5ffecd01a2dbf1b7790608df002ea7` |
| `maker` | `8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c` |
| `buyer` | `8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394` |
| `feed_id` | `ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` |
| `direction` | `00` |
| `barrier` | `0004f54304000000` |
| `expo` | `f8ffffff` |
| `window_end` | `802ec86a00000000` |
| `payout` | `00e1f50500000000` |
| `premium` | `fef7070000000000` |
| `valid_until` | `0addc66a00000000` |
| `nonce` | `2a00000000000000` |

---

## 7. Transaction shapes

- **Fill** (built by the web app, signed by the buyer):
  1. `ComputeBudget.setComputeUnitLimit`
  2. `ComputeBudget.setComputeUnitPrice`
  3. Ed25519 verify
  4. `fill_quote(nonce)`

  The Ed25519 instruction must sit directly before `fill_quote`; check that wallets don't insert
  anything between them (Phantom, Solflare, Backpack). About 900 bytes with a legacy
  message, under the 1,232 limit.
- **Prove** (keeper, or anyone):
  1. The Pyth receiver's posting transactions: encoded-VAA write, verify, `post_update` (or
     `post_update_atomic`).
  2. `[prove_touch × k]` with k ≤ 4 covers per transaction, all reading the same `PriceUpdateV2`.
  3. Optionally close the update account (`closeUpdateAccounts`).

  Build it with `PythSolanaReceiver.newTransactionBuilder` → `addPostPriceUpdates` →
  `addPriceConsumerInstructions`. If the buyer has no USDC token account any more, the keeper adds
  an idempotent ATA-create ahead of `prove_touch`, paying for it.
- **Settle** (keeper, or anyone): `[settle_expired × k]`.

---

## 8. Maker RFQ API

HTTP and JSON, one server per maker (`apps/maker`, `node:http`). Amounts and `i64`s travel as decimal
strings.

**`GET /health`.** Returns 200:

```json
{ "ok": true, "maker": "<base58>", "name": "A", "feeds": ["0xef0d…"], "free": "250.000000", "priceAgeMs": 412, "feedPrices": [{"feedId":"0xef0d…","priceAgeMs":412,"ok":true}], "staleFeeds": [], "priceSource": "hermes", "hermesAgeMs": 409, "clockLagSecs": 0, "version": "1" }
```

Freshness is judged **per feed**. A feed whose price is older than `MAKER_MAX_PRICE_AGE_SECS`
(default 10 s) is listed in `staleFeeds`, and `feedPrices` gives each feed's age and verdict.
`priceAgeMs` stays the worst feed's age, for older clients. The maker returns 503 only when *every*
advertised feed is stale (or the free balance hasn't been read, or the cluster clock lags by more
than the start delay): a client gates the market named in `staleFeeds`, not the whole maker.

  This matters because the push feeds' cadence is per feed, not uniform (RESEARCH.md §1, measured
  8 Dec 2026): SOL/USD and BTC/USD update every few seconds, but **ETH/USD's pro-compatible push
  feed only every ~255 s**, so a keyless maker reading ETH/USD is always older than the 10 s limit
  while SOL/USD and BTC/USD quote fine. A Pyth key (Hermes, ~400 ms, all three feeds) is what
  actually covers ETH/USD. `priceSource` is `hermes` (API key, ~400 ms) or `push-feed` (the keyless
  mainnet push feeds). With a key the push feeds still run beside Hermes: the newer tick per feed
  wins, so a dead or refused Hermes stream degrades prices to the push feed's age instead of
  stopping quotes. `hermesAgeMs`, the age of the last Hermes update, reports that degradation:
  `null` before the first update, absent when the maker runs keyless.

  `reserved` is the collateral promised to quotes signed in the last TTL that have not filled yet,
  and `available` is `free − reserved` (bounded at zero): the headroom a client should size a quote
  against. The maker will not sign a quote whose collateral exceeds `available`, so concurrent
  quotes cannot each pass the free check and then all fill past the maker's balance (the aggregate
  new-cover exposure a per-quote check alone cannot catch).

**`POST /quote`.** Request, body ≤ 4 KB:

```json
{
  "buyer": "<base58 pubkey>",
  "feedId": "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  "direction": "down",
  "barrier": "18320000000",
  "expo": -8,
  "windowEnd": 1791504000,
  "payout": "100000000"
}
```

200 response:

```json
{
  "message": "<base64, 229 bytes>",
  "signature": "<base64, 64 bytes>",
  "maker": "<base58>",
  "premium": "522238",
  "validUntil": 1791417610,
  "model": { "spot": "200.00000000", "sigma": 0.6, "tSeconds": 86400, "fair": 0.0028020658, "ask": 0.0052223757 }
}
```

- **`model` is informational.** Clients **decode `message`**, check that every field matches the
  request (`buyer`, `feed_id`, `direction`, `barrier`, `expo`, `window_end`, `payout`), and display
  the decoded premium. They never display the JSON `premium`.
A failed or stalled chain read (the balance, start delay and clock offset come from the same read)
makes the maker fail closed: `/health` answers 503 and every quote refuses with `clock_lag`, so it
never promises collateral it may no longer hold or opens a window on a stale clock. The read is
retried every 5 s; `MAKER_CHAIN_MAX_AGE_SECS` (default 30) bounds how long it stays trusted.

- **Errors:**
  - `400 {"error":"bad_request","detail":"…"}`
  - `409 {"error":"no_quote","reason":…}`, where `reason` is one of `unsupported_feed`,
    `barrier_crossed`, `too_close`, `window_out_of_range`, `payout_too_large`, `prob_too_high`,
    `wide_confidence`, `clock_lag` (the cluster's clock lags the maker's by more than the start
    delay, PRICING.md §4), `insufficient_capital` (the maker's free balance can't cover
    `payout − premium`, so the fill would fail on chain)
  - `429 {"error":"rate_limited"}`
  - `503 {"error":"stale_price"}`
- **Limits:** CORS for `MAKER_ALLOWED_ORIGINS` only (`*` allows any origin: the API holds no
  credentials and each quote is signed for the wallet that asked); a per-IP token bucket (burst 10, one per
  second). Behind a proxy, `MAKER_TRUST_PROXY=true` keys it on the **last** `X-Forwarded-For` entry,
  the one the proxy appended; earlier entries come from the client. Idle clients are forgotten; past
  50,000 active clients, new ones get 429 until some go idle.
- **Request validation (400):** `buyer` a public key; `feedId` 32 bytes of hex; `direction` `down` or
  `up`; `barrier` a positive integer string within i64 and `payout` within u64 (as on chain);
  `expo` −8; `windowEnd` an integer; `payout` at least 1 USDC.
- **Pricing and refusals:** [PRICING.md](PRICING.md) §3–4.

---

## 9. Keeper

The normative behaviour of `apps/keeper`.

- **Watch.** Every `KEEPER_POLL_MS`, `getProgramAccounts(program)` with the Armed-cover filters (§3.4).
  Keep an in-memory map. Rebuild watches and money state from chain on restart; coverage alone is
  durable (ADR 0018, superseding that part of ADR 0010). Also subscribe to
  program-account changes with the same filters, so a cover is watched from its fill rather than
  from the next poll: a touch in its first seconds is proven too.
- **Clock.** Judge windows and deadlines by the cluster's `Clock` sysvar, as the program does, not
  by the machine's clock; refresh the offset every cycle.
- **Stream.** Two sources, both proven with **that exact update** when all of these hold:
  - `window_start ≤ publish_time ≤ window_end`
  - the price is at or beyond the barrier in the cover's direction
  - `conf × 10,000 ≤ max_conf_bps × price`

  1. Hermes, when there is an API key (server-side): the keeper posts the signed update through the
     receiver, then proves against the posted account. A live Hermes entry is domain-checked like a
     historical one (positive i64 price, u64 confidence, i32 exponent, safe-integer publish time, a
     requested feed): a malformed stream event is skipped and reported, never applied.
  2. The sponsored push-feed account on the program's cluster, subscribed to (each update as the
     cluster confirms it) and polled every `KEEPER_PUSH_POLL_MS` (10 s) as the fallback for a
     dropped socket: keyless, and the account itself is the proof, so nothing is posted. If the feed moves on before
     the transaction lands, the proof fails harmlessly and the next tick is tried. On devnet the feed
     updates only every ~5 minutes (RESEARCH.md §1), so real-time proofs there need Hermes.
- **Post promptly.** Batch up to `KEEPER_BATCH` covers that the same update trips. One failing
  instruction fails the whole transaction, so a failed batch is retried one cover at a time: a cover
  someone else already proved must not cost the others in its batch their proof. A failure because
  a cover is no longer Armed is normal: drop it. Other failures are retried on the next update until
  `window_end + grace`. Exponential proof backoff is capped at one second before the proof
  deadline on the cluster clock; during that final second a cover is not held back by rest,
  although in-flight proofs are still excluded. This reserves a retry opportunity, not a guarantee
  of network confirmation. Settlements batch the same way.
- **Sweep** (with an API key). Attempt to check every second of a cover's window against Pyth's signed
  prices, live or afterwards. The keeper keeps, per armed cover, the publish-time ranges it hasn't
  checked tick by tick: the part of the window its feed streamed past before the keeper watched the
  cover (a restart, a cover heard of on the next poll), any gap between consecutive Hermes ticks of
  more than one second (a dropped stream), and the seconds after a proof attempt that failed for
  any reason but `NotArmed`. Each background step also opens newly eligible unobserved seconds
  through `min(window_end, cluster_now − 5)`, even if Hermes never delivers a first tick or never
  resumes after a stall. A per-cover frontier distinguishes already opened or checked seconds from
  this new trailing interval; advancing it never erases an unchecked or failed-proof range.
  A background loop takes the unchecked range of the cover with the
  nearest proof deadline, fetches every signed update in its first 60 seconds from Benchmarks
  (`GET /v1/updates/price/{from}/{seconds}`, one request, at most one every 1.2 s, inside Pyth's 10
  requests per 10 s), and proves with the first update that trips each cover of that feed, posting
  it like a live one. Seconds less than 5 s old are left to the stream. A historical response must
  be a nonempty list of updates, each with exactly the requested feeds, positive i64 prices, u64
  confidence, i32 exponents, safe-integer publish times and nonempty canonical-base64 binary data
  labelled `base64`. Benchmarks may repeat a requested feed within one entry with identical terms
  (measured 8 Dec 2026: both `parsed` and the accumulator carry the same update twice); that is one
  tick, kept once. A repeat with different terms is a revision the keeper cannot disambiguate, so it
  is malformed, not a licence to guess. A malformed or empty response is not evidence of checked
  time: leave the requested span queued. These are schema checks, not off-chain signature verification or proof
  of provider completeness; the receiver and program still verify every submitted proof.
  A successfully checked non-crossing span retires those seconds only; failed proof seconds stay
  queued. Only a proof that landed, or `NotArmed`, retires all of a cover's ranges.
- **Durable coverage** (with Benchmarks). Save the frontier and unchecked ranges every 5 seconds
  in `KEEPER_STATE_DIR`, bound to the RPC genesis hash, program, mint and every immutable cover
  field. Restore only against a fresh Armed account and initialized cluster clock; never restore
  terminal status or create watches from disk. Changed lifetimes, scope mismatches, clock rollback
  and invalid state require full recovery. Retain expired uncertainty while its Armed lifetime is
  watched, so a running clock adjustment cannot recertify it as checked. Persist no checked second
  newer than `cluster_now − 5`.
  Retain absent unexpired records for lagging chain reads. Before proof I/O, crossing, skipped and
  late/out-of-order ticks reopen unchecked seconds in a fsynced invalidation journal. These must
  survive both durable and pending snapshot replacements; older fetch/proof completion cannot
  erase concurrent invalidations. The input durability boundary is successful fsync, not callback
  entry. Snapshots and journal use bounded strict checksummed data and atomic fsynced replacement;
  a failed save never claims durable progress. Limits: 16 MiB each, 10,000 covers, 100,000 snapshot
  ranges and 100,000 journal records. Never evict unknown coverage to meet a limit. The in-memory
  journal is bounded by the record limit; on overflow the store is poisoned (health fails, no
  snapshot is written) and the next start does a full recovery rather than certify dropped time. One
  trusted writer/directory; corrupt or unavailable storage fails health while proving continues
  best-effort.
- **Recovery envelope.** Estimate restart work from the last durable coverage plus newer gaps,
  including busy covers, unsaved/replayed tail and 60 seconds of additional outage within each
  window. Sum `ceil(range_seconds / 60)` per range, conservatively counting peers separately. In
  deadline order accumulate request time (15 seconds + 1.2-second spacing per request) and a
  60-second proof reserve for every cover in the prefix; add the additional outage elapsed once.
  Outage/proof reserves are configurable bounded integers. Report at-risk covers when the prefix
  exceeds remaining deadline time. This is alerting, not admission or a confirmation guarantee:
  cold starts, lost volumes, long outages, provider omissions, excessive load or blocked proofs
  can still lose a touch. Expired unknown coverage is reported separately, never called checked.
- **Settle.** For covers with now > `window_end + grace` + 5 s, send `settle_expired` in batches.
- **CLI**, "prove it yourself": `node apps/keeper/src/cli.ts prove --cover <address> --at <unix> [--dry-run]`.
  It fetches the first signed Hermes update at or after `--at`, checks it with `prove_touch`'s
  rules, and posts and proves it. `--scan` instead searches the cover's whole window so far, a
  minute per Benchmarks request, and proves with the first update that trips it: nobody needs to
  know when the touch happened. `--push-feed` tries the cluster's current push-feed account instead
  (keyless). `--dry-run` prints the verdict and stops; `show --cover` prints a cover.
- **Logs and health.** JSON lines; never the API key or a keypair. `GET /health` reports the watched
  count, the age of the last successful price read (`lastTickAgeMs`; a read counts even if the feed
  hasn't moved, since devnet's moves every ~5 minutes), the age of the last successful chain cycle
  (`lastCycleAgeMs`), the sweep's backlog (`sweep.backlogSecs`, unchecked seconds across armed
  covers; null without a key), the last proof (with `origin` live or history), the last settlement, the last error, the solvency check
  (`vault ≥ Σ free + Σ armed payouts`) and the keeper's own SOL (`feeBalanceSol`), which pays every
  proof's and settlement's fee. It warns in the logs below 0.05 SOL, and answers 503 if solvency
  fails, if either age passes a minute, or below 0.01 SOL. With Benchmarks it also answers 503
  before persistence is ready, on persistence errors, a save more than 10 seconds old, or any
  recovery-at-risk cover; report checkpoint freshness, restored count and budget assumptions.
  Graceful shutdown stops new work, awaits every in-flight proof and sweep step (so a transaction
  already sent is not cut off), then awaits queued saves and attempts a final conservative save.
  The vault and the accounts are read in separate calls, so a proof landing between them
  looks like a shortfall once: solvency fails only on a shortfall seen in two consecutive cycles.

---

## 10. Errors

`KissError`, in this order. Anchor numbers custom errors from 6000.

| Code | Name | Meaning |
|---|---|---|
| 6000 | `Paused` | Fills are paused |
| 6001 | `NotUpgradeAuthority` | `initialize` signer isn't the program's upgrade authority |
| 6002 | `Unauthorized` | Signer isn't the admin, the maker's authority or the cover's buyer |
| 6003 | `InvalidConfig` | A config value is out of bounds |
| 6004 | `InvalidAmount` | Zero amount |
| 6005 | `InsufficientFree` | The maker's free balance is too low |
| 6006 | `MissingEd25519Instruction` | No Ed25519 instruction directly before `fill_quote` |
| 6007 | `InvalidEd25519Instruction` | Header, count, instruction indices or offsets invalid |
| 6008 | `QuoteMalformed` | Message isn't 229 bytes or doesn't decode |
| 6009 | `QuoteDomain` | Wrong domain or version |
| 6010 | `QuoteProgram` | Quote is for another program |
| 6011 | `QuoteMint` | Quote is for another USDC mint (deployment) |
| 6012 | `QuoteMaker` | Signer ≠ `quote.maker` ≠ maker account |
| 6013 | `QuoteNonce` | Nonce argument ≠ signed nonce |
| 6014 | `QuoteBuyer` | Transaction signer ≠ `quote.buyer` |
| 6015 | `QuoteExpired` | Now > `valid_until` |
| 6016 | `WindowTooShort` | Window under `MIN_WINDOW_SECS` after the start delay |
| 6017 | `WindowTooLong` | `window_end` more than `MAX_WINDOW_SECS` away |
| 6018 | `InvalidBarrier` | Barrier ≤ 0 |
| 6019 | `PayoutOutOfRange` | Payout below `MIN_PAYOUT` or above `max_payout` |
| 6020 | `InvalidPremium` | Premium is 0 or ≥ payout |
| 6021 | `NotArmed` | The cover already tripped or expired |
| 6022 | `ProofTooLate` | Now > `window_end + grace` |
| 6023 | `NotFullyVerified` | The price update isn't `Full` |
| 6024 | `FeedMismatch` | Wrong feed |
| 6025 | `ExponentMismatch` | Wrong exponent |
| 6026 | `OutsideWindow` | `publish_time` outside the window |
| 6027 | `InvalidPrice` | Price ≤ 0 |
| 6028 | `ConfidenceTooWide` | `conf/price` above the cover's limit |
| 6029 | `NotCrossed` | The price doesn't reach the barrier |
| 6030 | `GraceNotElapsed` | Too early to settle |
| 6031 | `MathOverflow` | Checked arithmetic failed |
| 6032 | `CoverArmed` | `close_cover` on a cover that is still Armed |

---

## Appendix A: golden-vector provenance (Node 24, stdlib only)

<details>
<summary><code>quote-vector.mjs</code>: prints the fields, message, signature and Ed25519 instruction header of §6.4</summary>

```js
import { createPrivateKey, createPublicKey, sign, verify, createHash } from 'node:crypto';
const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58dec = (s) => { let n = 0n; for (const c of s) n = n * 58n + BigInt(A.indexOf(c)); const out = []; while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; } for (const c of s) { if (c !== '1') break; out.unshift(0); } return Buffer.from(out); };
const b58enc = (buf) => { let n = BigInt('0x' + (buf.toString('hex') || '0')); let s = ''; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const b of buf) { if (b !== 0) break; s = '1' + s; } return s; };
// PKCS#8 DER prefix for a raw 32-byte Ed25519 seed (public test seeds only)
const fromSeed = (seed) => createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
const rawPub = (k) => createPublicKey(k).export({ format: 'der', type: 'spki' }).subarray(12);

const makerSigner = fromSeed(Buffer.alloc(32, 1));
const maker = rawPub(makerSigner);
const buyer = rawPub(fromSeed(Buffer.alloc(32, 2)));
const i64 = (v) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v)); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
const fields = [
  ['domain', Buffer.from('KISS_QUOTE_00001', 'ascii')],
  ['program_id', Buffer.alloc(32, 0x11)],
  ['usdc_mint', b58dec('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')],
  ['maker', maker], ['buyer', buyer],
  ['feed_id', Buffer.from('ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d', 'hex')],
  ['direction', Buffer.from([0])], ['barrier', i64(18320000000n)], ['expo', i32(-8)],
  ['window_end', i64(1791504000)], ['payout', u64(100000000)], ['premium', u64(522238)],
  ['valid_until', i64(1791417610)], ['nonce', u64(42)],
];
let off = 0;
for (const [n, b] of fields) { console.log(n.padEnd(12), off, b.length, b.toString('hex')); off += b.length; }
const msg = Buffer.concat(fields.map((f) => f[1]));
const sig = sign(null, msg, makerSigner);
console.log('len', msg.length, 'maker', b58enc(maker), 'buyer', b58enc(buyer));
console.log('message', msg.toString('hex'));
console.log('sha256', createHash('sha256').update(msg).digest('hex'));
console.log('signature', sig.toString('hex'), 'verifies', verify(null, msg, createPublicKey(makerSigner), sig));
const ix = Buffer.concat([Buffer.from([1, 0]), u16(48), u16(0xffff), u16(16), u16(0xffff), u16(112), u16(msg.length), u16(0xffff), maker, sig, msg]);
console.log('ed25519 ix', ix.length, 'bytes; header', ix.subarray(0, 16).toString('hex'), 'sha256', createHash('sha256').update(ix).digest('hex'));
```

</details>
