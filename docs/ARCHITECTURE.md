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
    RH["Route handlers<br/>/api/price · /api/positions · /api/faucet"]
  end
  subgraph VM["Free VM (Oracle Cloud), behind Caddy"]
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
  end
  H["Pyth Hermes / Benchmarks<br/>API key"]
  PF["Pyth push feeds<br/>mainnet, keyless, ~5 s"]

  W -- "POST /quote" --> MA & MB
  W --> RH
  RH -- "prices: Hermes with a key, else" --> H
  RH -- "push feeds" --> PF
  RH -- "getMultipleAccounts" --> J
  W -- "fill tx" --> WA -- "sign" --> P
  MA & MB -- "prices: Hermes or push feeds" --> H & PF
  K -- "stream (with a key)" --> H
  K -- "post update" --> R
  K -- "or prove with the cluster's push-feed account" --> P
  K -- "prove_touch · settle_expired" --> P
  P --- V
  P -. "reads PriceUpdateV2" .-> R
```

| Component | Responsibility | State | Secrets | Code |
|---|---|---|---|---|
| Program | Escrow, quote verification, proof verification, settlement | All money state: Config, Maker, Cover, vault | None (PDAs) | `programs/kiss` (M1) |
| SDK | IDL, PDAs, the quote codec, instruction builders, account fetchers | None | None | `packages/sdk` (M2) |
| Pricing | Touch probability, premium, delta, EWMA σ | None | None | `packages/pricing` (M2) |
| Jupiter reader | Position PDAs, decoding, liquidation price | None | None | `packages/jupiter` (M3) |
| Maker ×2 | Price a request, sign the quote | Latest prices in memory | Maker authority key | `apps/maker` (M2) |
| Keeper | Watch armed covers, prove touches, settle expiries, "prove it yourself" CLI | Watch list in memory | Fee-payer key, Pyth key | `apps/keeper` (M2) |
| Web | Ticket, quote race, covers, proof cards, makers page | None (wallet + chain) | Server side only: Pyth key, mainnet RPC | `apps/web` (M4) |

The chain is the database (ADR 0010). Every service can restart at any time and rebuild from chain
reads and the price stream.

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
the program's cluster, which is itself a `Full` `PriceUpdateV2`, and passes that account straight to
`prove_touch`, with nothing to post. If the feed moves on before the transaction lands, the proof
fails harmlessly and the next tick is tried (PROTOCOL.md §9).

"Prove it yourself" is the same flow started from the CLI with a historical update:
`node apps/keeper/src/cli.ts prove --cover <address> --at <unix>` (`--push-feed` for the keyless
path).

### 2.3 No touch

After `window_end + grace`, anyone, usually the keeper, calls `settle_expired`, and the maker's
`free` gains the payout. Before that moment only proofs are possible; after it, only settlement
(PROTOCOL.md I6).

## 3. Environments

| Environment | Used for | Program | Pyth | Jupiter | USDC |
|---|---|---|---|---|---|
| LiteSVM (in-process) | Program tests, invariant test | Loaded `.so` | Synthetic `PriceUpdateV2` accounts | — | Test mint |
| Surfpool (offline, local) | `pnpm e2e:local`, `pnpm dev:local` for the web app | Deployed under a throwaway id, then cloned to the declared id (`surfnet_cloneProgramAccount`) | Push-feed accounts written in the receiver's exact layout: mainnet prices mirrored every 2 s, a synthetic walk, or scripted prints | Read from mainnet by the web app | Test mint (faucet in the web app) |
| Devnet | End-to-end gate, demo, judging | `KissVNBh…`, upgradeable | Real updates; the keeper proves from the cluster's push feeds (~5 min) until there is a Pyth key | — | tUSDC `DL1xgag…`, from the app's faucet |
| Mainnet | Position reads; optional canary (owner-approved) | Canary only, `max_payout` 10 USDC | Real updates | Real positions, read-only | USDC |

## 4. Deployment (hackathon)

$0 in all (ADR 0016).

```mermaid
flowchart TB
  subgraph Vercel["Vercel (free tier)"]
    WEB["apps/web<br/>env: NEXT_PUBLIC_* + PYTH_API_KEY, FAUCET_KEYPAIR, MAINNET_RPC_URL (server)"]
  end
  subgraph VM["Oracle Cloud free VM: Docker Compose behind the system Caddy"]
    C["Caddy, TLS<br/>&lt;ip&gt;.sslip.io"]
    MA["maker-a :18787"]
    MB["maker-b :18788"]
    KE["keeper :18790"]
    C -- "/maker-a" --> MA
    C -- "/maker-b" --> MB
    C -- "/keeper" --> KE
  end
  RPC["Public devnet and mainnet RPC"]
  PY["Pyth Hermes<br/>API key"]
  WEB --> RPC
  WEB --> PY
  MA & MB & KE --> PY
  MA & MB & KE --> RPC
  WEB -. "browsers: POST /quote, GET /health" .-> C
```

- **Up through 23 Oct.** Everything stays live until the judging deadline.
- **Health.** Each service exposes `/health` (through Caddy: `/maker-a/health`, `/maker-b/health`,
  `/keeper/health`); `pnpm ops status` reads them all, with I1 and the faucet's float.
- **Secrets.** On the VM, one mode-600 env file per service; on Vercel, sensitive environment values.
  Never in the repository or an image. The names are in [`.env.example`](../.env.example).

## 5. Repository layout

Each directory is created in the milestone that needs it (ADR 0001). The M0 spike (`pyth-spike`,
`spike/`) was never created: the program's LiteSVM tests cover its checks, and its live half waits
on the Pyth key (STATUS.md, M0 gate).

```
kiss/
├── programs/
│   └── kiss/               M1: src/{lib, constants, state, errors, quote, ed25519}.rs,
│                           src/instructions/*.rs (one file per instruction), tests/ (LiteSVM)
├── packages/
│   ├── pricing/            M2: pure math, golden vectors, fast-check properties
│   ├── sdk/                M2: IDL copy, PDAs, quote codec, Ed25519 ix, builders, fetchers
│   └── jupiter/            M3: PDAs, decoders, liquidation price, mainnet fixtures
├── apps/
│   ├── maker/              M2: node:http RFQ server (runs as A and B)
│   ├── keeper/             M2: watcher, prover, settler, CLI
│   └── web/                M4: Next.js 16
├── scripts/                ops (init, deposit, withdraw, pause, status), lib, local-stack (Surfpool),
│                           e2e-local, dev-local; e2e-devnet in T-21
├── docs/                   this documentation
└── .claude/                agent configuration (AGENTS.md → Claude Code)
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
| Pyth API down or key expired | Makers refuse (`stale_price`); the keeper can't stream | Existing covers wait; proofs accepted until `window_end + grace` (10 min); renew the key |
| RPC rate-limited | Slow fills and proofs | Provider RPC; retries with backoff; priority fees |
| Pyth post succeeds, `prove_touch` fails | Update account left open | Retry `prove_touch` with the same account; reclaim its rent later |
| Buyer's USDC account closed | `prove_touch` fails | The keeper prepends an idempotent ATA create |
| Buyer's USDC account frozen | Can't pay | The cover expires after grace; stated in SECURITY.md |
| Quote expires before the wallet signs | `QuoteExpired` | The UI re-requests quotes (TTL countdown) |
| Wallet inserts an instruction between Ed25519 and `fill_quote` | `MissingEd25519Instruction` | Verified per wallet in M4; fallback in ADR 0007 |
| Program paused | No fills | Withdrawals, proofs and settlement unaffected |

## 8. Numbers to keep in view

| Quantity | Value | Source |
|---|---|---|
| Fill transaction size | ~900 B of 1,232 | PROTOCOL.md §7 |
| `Cover` rent | ≈ 0.00161 SOL | 189 B at 5,080 lamports/byte |
| Program rent | ≈ 1.5–2.5 SOL for 300–500 KB | RESEARCH.md §3 |
| Proof cost | Measure at M0 (receiver fee, VAA account rent, transactions) | T-04 |
| Quote TTL | 10 s | `MAKER_QUOTE_TTL_SECS` |
| Start delay, grace | 3 s, 600 s | PROTOCOL.md §2 |
