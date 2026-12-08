# Architecture

How Kiss's parts fit together, where each one runs, and how it fails. The specs live in
[PROTOCOL.md](PROTOCOL.md) and [PRICING.md](PRICING.md); the decisions behind them in [adr/](adr/).

## 1. System

```mermaid
flowchart LR
  subgraph Browser
    W["Web app<br/>Next.js 16"]
    WA["Wallet<br/>Phantom · Solflare · Backpack"]
  end
  subgraph Vercel
    RH["Route handlers<br/>/api/price · /api/positions · /api/rpc · /api/faucet · /api/actions"]
  end
  subgraph VM["Services host, behind Caddy"]
    MA["Maker A<br/>fixed σ"]
    MB["Maker B<br/>EWMA σ"]
    K["Keeper<br/>prove · settle"]
  end
  subgraph Devnet["Solana devnet"]
    P["Kiss program"]
    V[("Vault<br/>USDC")]
    R["Pyth receiver"]
  end
  subgraph Mainnet["Solana mainnet (read-only)"]
    J["Jupiter Perps<br/>Position · Custody"]
    PH["Phoenix Perps<br/>Hawkeye views"]
  end
  H["Pyth Hermes / Benchmarks<br/>API key"]
  PF["Pyth push feeds<br/>mainnet, keyless, per feed"]

  W -- "POST /quote" --> MA & MB
  W --> RH
  RH -- "prices: Hermes with a key, else" --> H
  RH -- "push feeds" --> PF
  RH -- "getMultipleAccounts" --> J
  RH -- "Hawkeye simulations" --> PH
  W -- "fill tx" --> WA -- "sign" --> P
  MA & MB -- "prices: Hermes, with the push feeds as the fallback" --> H & PF
  K -- "stream (with a key)" --> H
  K -- "post update" --> R
  K -- "or prove with the cluster's push-feed account" --> P
  K -- "prove_touch · settle_expired" --> P
  P --- V
  P -. "reads PriceUpdateV2" .-> R
```

| Component | Responsibility | State | Secrets | Code |
|---|---|---|---|---|
| Program | Escrow, quote verification, proof verification, settlement, closing settled covers | All money state: Config, Maker, Cover, vault | None (PDAs) | `programs/kiss` |
| SDK | IDL, PDAs, the quote codec, instruction builders, account fetchers, Pyth reads, a closed cover's history | None | None | `packages/sdk` |
| Pricing | Touch probability, premium, delta, EWMA σ | None | None | `packages/pricing` |
| Jupiter reader | Position PDAs, decoding, liquidation price | None | None | `packages/jupiter` |
| Phoenix reader | Hawkeye view instructions, simulations, decoding, liquidation price | None | None | `packages/phoenix` |
| Maker ×2 | Price a request, sign the quote | Latest prices in memory | Maker authority key | `apps/maker` |
| Keeper | Watch armed covers, prove touches (live, and from history with the sweep), settle expiries, "prove it yourself" CLI | Chain-derived watches; durable coverage snapshot + invalidation journal | Fee-payer key, Pyth key | `apps/keeper` |
| Web | Landing, public risk report, local watchlist, ticket (recipes, quote race, model reference, availability gate), covers, proof cards, makers, ledger, Blinks, terms/privacy/risk pages | Wallet + chain; watchlist only in `localStorage` | Server side only: Pyth key, keyed RPC URLs, faucet key | `apps/web` |

The chain remains the money database. Makers rebuild from chain and prices (ADR 0010). The keeper
also preserves lifetime-bound coverage in a persistent single-writer volume (ADR 0018), because
replaying an entire long window on restart can exceed its grace period. Coverage is never authority
or a terminal receipt; cold/lost-state or overloaded recovery remains best-effort.

## 2. Flows

### 2.1 Buy cover

```mermaid
sequenceDiagram
  autonumber
  actor B as Buyer
  participant W as Web app
  participant M as Makers A, B
  participant WL as Wallet
  participant P as Kiss
  B->>W: position (or manual), trigger, window, payout
  W->>W: probability table (packages/pricing)
  par each maker, 1.5 s timeout
    W->>M: POST /quote {buyer, feedId, direction, barrier, expo, windowEnd, payout}
    M-->>W: {message (229 B), signature, premium, validUntil}
  end
  W->>W: decode each message, check it matches the request, rank by decoded premium
  B->>W: Buy the best quote
  W->>WL: tx [ComputeBudget ×2, Ed25519(maker, message, sig), fill_quote(nonce)]
  WL->>P: signed tx
  P->>P: introspect Ed25519 ix, bind quote, check window and amounts
  P->>P: premium buyer → vault; Maker.free −= payout − premium; Cover = Armed
  P-->>W: signature, then the cover appears on the covers page
```

### 2.2 A touch, proven by the keeper (or anyone)

```mermaid
sequenceDiagram
  autonumber
  participant H as Hermes stream
  participant K as Keeper
  participant R as Pyth receiver
  participant P as Kiss
  H-->>K: signed update: price, conf, publish_time
  K->>K: for armed covers of this feed: in window? crossed? conf ok?
  K->>R: post update (encoded VAA → verify → post_update)
  R-->>K: PriceUpdateV2 at Full
  K->>P: prove_touch × k (same update account)
  P->>P: Full, feed, expo, window, conf, crossed, now ≤ end + grace
  P->>P: Cover = Tripped; vault → buyer USDC: payout
```

Without a Pyth key the keeper uses the keyless path. It polls the sponsored push-feed account on
the program's cluster (its cadence is per feed — SOL/USD and BTC/USD every few seconds on mainnet,
ETH/USD only every ~255 s; RESEARCH.md §1), which is itself a `Full` `PriceUpdateV2`, and passes
that account straight to `prove_touch`, with nothing to post. If the feed moves on before the
transaction lands, the proof fails harmlessly and the next tick is tried (PROTOCOL.md §9).

With a Pyth key the keeper also sweeps: for every armed cover it keeps the seconds of the window it
hasn't checked tick by tick (a restart, a dropped stream, a proof that failed) and re-checks them from
Pyth Benchmarks, proving with the signed update it finds (PROTOCOL.md §9).
Snapshots retain checked progress and old gaps; a durable journal reopens late/pending-proof
seconds before asynchronous IO, including those in queued snapshots. The last five seconds are
replayed. Health exposes persistence freshness and cumulative recovery work against deadlines.

"Prove it yourself" is the same flow started from the CLI: `node apps/keeper/src/cli.ts prove
--cover <address>` with `--at <unix>` (one historical update), `--scan` (search the window so far)
or `--push-feed` (the keyless path).

### 2.3 No touch

After `window_end + grace`, anyone, usually the keeper, calls `settle_expired`, and the maker's
`free` gains the payout. Before that moment only proofs are possible; after it, only settlement
(PROTOCOL.md I6).

### 2.4 Closing a settled cover

Once a cover is Tripped or Expired and its proof deadline has passed, its buyer can close it and take
the rent back (`close_cover`, ADR 0017). Its page still opens afterwards: the SDK rebuilds the cover
from its transactions, the terms from the fill's signed quote and the outcome from the program's
log lines. Readers attribute logs through the runtime's invocation stack, excluding other
programs and CPI callees. The quote comes from the Ed25519 instruction directly before that
address's `fill_quote`, with its signer and Cover PDA checked.

## 3. Environments

| Environment | Used for | Program | Pyth | Jupiter | USDC |
|---|---|---|---|---|---|
| LiteSVM (in-process) | Program tests, invariant test | Loaded `.so` | Synthetic `PriceUpdateV2` accounts | — | Test mint |
| Surfpool (offline, local) | `pnpm e2e:local`, `pnpm dev:local` for the web app | Deployed under a throwaway id, then cloned to the declared id (`surfnet_cloneProgramAccount`) | Push-feed accounts written in the receiver's exact layout: mainnet prices mirrored every 2 s, a synthetic walk, or scripted prints | Read from mainnet by the web app | Test mint (faucet in the web app) |
| Devnet | The public deployment, `pnpm e2e:devnet`, `pnpm smoke` | `KissVNBh…`, upgradeable | Real updates; the keeper streams Hermes with a key, else proves from the cluster's push feeds (~5 min) | — | tUSDC `DL1xgag…`, from the app's faucet |
| Mainnet | Position reads; not yet deployed (a capped launch is on the roadmap) | — | Real updates | Real positions, read-only | USDC |

## 4. Deployment

The public devnet deployment, $0 in all (ADR 0016). [OPERATIONS.md](OPERATIONS.md) has the steps.

```mermaid
flowchart TB
  subgraph Vercel["Vercel (free tier)"]
    WEB["apps/web<br/>env: NEXT_PUBLIC_* + PYTH_API_KEY, FAUCET_KEYPAIR, SOLANA_RPC_URL, MAINNET_RPC_URL (server)"]
  end
  subgraph VM["A VM: Docker Compose behind the system Caddy"]
    C["Caddy, TLS<br/>&lt;ip&gt;.sslip.io"]
    MA["maker-a :18787"]
    MB["maker-b :18788"]
    KE["keeper :18790"]
    C -- "/maker-a" --> MA
    C -- "/maker-b" --> MB
    C -- "/keeper" --> KE
  end
  RPC["Devnet and mainnet RPC"]
  PY["Pyth Hermes<br/>API key"]
  WEB --> RPC
  WEB --> PY
  MA & MB & KE --> PY
  MA & MB & KE --> RPC
  WEB -. "browsers: POST /quote, GET /health" .-> C
```

- **Health.** Each service exposes `/health` (through Caddy: `/maker-a/health`, `/maker-b/health`,
  `/keeper/health`); `pnpm ops status` reads them all, with I1 and the faucet's float.
- **Container hardening.** Each service runs as the nonroot `node` user with `cap_drop: [ALL]`,
  `no-new-privileges`, `init: true` and a **read-only root filesystem** (only `/tmp` as tmpfs and the
  keeper's volume are writable), so a compromised service cannot modify its image or the host
  (SECURITY.md S24). The base image is pinned by manifest digest (S24).
- **Keeper storage.** Compose mounts `keeper-state` at `/app/.state/keeper`, writable by the
  nonroot node user. Redeploy preserves it; no shared writers or volume deletion while covers are
  armed. Checksums detect corruption, not a malicious host. Storage/capacity failures answer 503.
  The in-memory invalidation journal is bounded by the record limit; if it ever overflows, the
  keeper discards the durable state, fails health and does a full recovery on restart rather than
  certify time it dropped (PROTOCOL.md §9).
- **Secrets.** On the VM, one mode-600 env file per service; on Vercel, sensitive environment values.
  Never in the repository or an image. The names are in [`.env.example`](../.env.example).

## 5. Repository layout

```
kiss/
├── programs/kiss/          the Anchor program: src/{lib, constants, state, errors, quote, ed25519}.rs,
│                           src/instructions/*.rs (one file per instruction), tests/program/ (LiteSVM)
├── packages/
│   ├── pricing/            pure math: touch probability, premium, delta, volatility
│   ├── sdk/                IDL copy, PDAs, quote codec, Ed25519 ix, builders, fetchers, Pyth reads
│   ├── jupiter/            Jupiter Perps PDAs, decoders, liquidation price, mainnet fixtures
│   └── phoenix/            Phoenix Perps via Hawkeye: views, decoders, live mainnet fixtures
├── apps/
│   ├── maker/              node:http RFQ server (runs as A and B)
│   ├── keeper/             watcher, prover, sweep, settler, CLI
│   └── web/                Next.js 16: app/ (routes), src/{components, lib, server}
├── scripts/                pnpm ops, the local stack (Surfpool), e2e-local, dev-local, e2e-devnet, smoke
├── deploy/                 the services' VM deployment and the web app's Vercel environment
├── docs/                   this documentation
└── .claude/                Claude Code settings, subagents and skills (AGENTS.md)
```

## 6. Configuration and secrets

`.env.example` is the single list of variable names, with comments. Rules:
- `PYTH_API_KEY`, `MAINNET_RPC_URL` and every `*_KEYPAIR` path are server-side only.
- `NEXT_PUBLIC_*` variables hold nothing secret: RPC URLs without keys, the program id, the mint,
  the maker URLs.
- Keypair files live in `.keys/` (gitignored), or in host secrets in deployment. Code reads paths
  and never prints key material.

## 7. Failure modes

| Failure | Effect | Recovery |
|---|---|---|
| Keeper down | Touches aren't proven in real time | Restart rebuilds from chain; historical proofs are accepted until `window_end + grace`; anyone can use the CLI; health alerting |
| One maker down | Fewer quotes | The UI shows maker health; the other maker still quotes |
| All makers down | No new covers | Existing covers are unaffected |
| Pyth API down or key expired | Makers fall back to the push feeds: SOL/USD and BTC/USD keep quoting a few seconds old, but ETH/USD's feed is ~255 s so that maker answers 503 and, with no key, the site shows no maker can quote; the keeper can't stream or sweep | Existing covers wait; proofs accepted until `window_end + grace` (10 min); renew the key |
| RPC rate-limited | Slow fills and proofs | Provider RPC; retries with backoff; priority fees |
| Pyth post succeeds, `prove_touch` fails | Update account left open | Retry `prove_touch` with the same account; reclaim its rent later |
| Buyer's USDC account closed | `prove_touch` fails | The keeper prepends an idempotent ATA create |
| Buyer's USDC account frozen | Can't pay | The cover expires after grace; stated in SECURITY.md |
| Quote expires before the wallet signs | `QuoteExpired` | The UI re-requests quotes (TTL countdown) |
| Wallet inserts an instruction between Ed25519 and `fill_quote` | `MissingEd25519Instruction` | Check each wallet before relying on it; fallback in ADR 0007 |
| Program paused | No fills | Withdrawals, proofs and settlement unaffected |

## 8. Numbers to keep in view

| Quantity | Value | Source |
|---|---|---|
| Fill transaction size | ~900 B of 1,232 | PROTOCOL.md §7 |
| `Cover` rent | ≈ 0.00161 SOL | 189 data bytes + 128 overhead, at 5,080 lamports/byte |
| Program rent | ≈ 1.5–2.5 SOL for 300–500 KB | RESEARCH.md §2 |
| Proof cost (Hermes) | 3 transactions, ~48,000 lamports, no rent kept; ~4 s from Pyth's publish to the proof on chain | RESEARCH.md §1 |
| Proof cost (push feed) | 1 transaction, `prove_touch` 18,795 CU | RESEARCH.md §1 |
| Quote TTL | 10 s | `MAKER_QUOTE_TTL_SECS` |
| Start delay, grace | 3 s, 600 s | PROTOCOL.md §2 |
