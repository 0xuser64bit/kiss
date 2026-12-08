# Operations

How to deploy, run and check a Kiss deployment, and the addresses of the public one on devnet. The
components and their failure modes are in [ARCHITECTURE.md](ARCHITECTURE.md); the threat model and
key custody in [SECURITY.md](SECURITY.md).

## The devnet deployment

| | |
|---|---|
| Web app | [setakiss.vercel.app](https://setakiss.vercel.app): a burner wallet and a test-USDC faucet work without an extension |
| Program | [`2Rg7a72ScjSoZhcwbAEm2pNxkJbtAimtZdCmQs1qL4N7`](https://explorer.solana.com/address/2Rg7a72ScjSoZhcwbAEm2pNxkJbtAimtZdCmQs1qL4N7?cluster=devnet), upgradeable, SBPF v2 |
| Upgrade authority and admin | `3bdgsL3Cipcq98aMWCw1c1G7W5KQ1yv4NfwieK8xb6CP` (can pause and tune new covers only; ADR 0012) |
| USDC | tUSDC, a test mint: [`DL1xgagZwvqrYQdtoDvs6Jikovk42ip6ZyoqReAciqRb`](https://explorer.solana.com/address/DL1xgagZwvqrYQdtoDvs6Jikovk42ip6ZyoqReAciqRb?cluster=devnet) (6 decimals) |
| Config | max payout 1,000 USDC · confidence limit 50 bps · start delay 3 s · grace 600 s |
| Makers | A `AejxpAk6bD1rVrucrNEqXykEfW4JKzaCfHzZkQrSW63E` (fixed σ) · B `2W1kGbnGyUiPKTKUKXFT3cYkxd1ZkLAMKDcoaTJHfYdp` (EWMA σ) |
| Keeper | `Ar3TePDennF7dJQ71ek9qeHu6JPFi7U7i5BpcTPsYyEa` (pays fees only) |
| Services | [maker A](https://92-4-67-109.sslip.io/maker-a/health) · [maker B](https://92-4-67-109.sslip.io/maker-b/health) · [keeper](https://92-4-67-109.sslip.io/keeper/health): each one's `/health`, on a VM behind Caddy (ADR 0016) |
| Deploy · initialize · upgrade | [`ovrC9rog…`](https://explorer.solana.com/tx/ovrC9rogpZvxSsav4vsQPgH6mCuW2vcNhxm6GiQDP3ZqHmRsuAXh1xrKPYUecdHcaBfQUZqvNSGKeghQHwypJt5?cluster=devnet) · [`4KHvL4od…`](https://explorer.solana.com/tx/4KHvL4odjcCDaiDBD7RKv4rs6RxTqFWJCNWmATfwVewZXSrQBLkAa3gAabhfiojhkHss9b7H4Q2oERuXc31EoC3E?cluster=devnet) · [`2fC4HXT9…`](https://explorer.solana.com/tx/2fC4HXT9QkUHPbDFapn7FFT3J3irtjPxtUUyFqHWNgb2xu6hWG7nVMtfirMpdZRiucFFvrYanvWtY6JXD8qjHkEh?cluster=devnet) (adds `close_cover`, ADR 0017) |

### On-chain evidence

Each of these can be checked in an explorer or with `cli.ts show`:

| What | Where |
|---|---|
| A market touch, proven with devnet's own Pyth push feed (no API key) | Cover [`6pEjfjdL…`](https://explorer.solana.com/address/6pEjfjdLE69RSzJCz72L1YKqaWU1F9VmY3iXK85AHc3E?cluster=devnet): Pyth SOL/USD $118.75 at 18:58:55 UTC on 30 Sep 2026, above its $118.73 trigger; proof [`3fFouT6G…`](https://explorer.solana.com/tx/3fFouT6GKYMuFhFSK74FqxR5jwUpFv9iMxwPe3cSaibFKDALSArpF9N1ABGu6AnqniXq1RJ9oRTVQZT7w81XdL1Y?cluster=devnet) |
| A touch proven with the signed Hermes update, 4 s after Pyth published it | Cover [`F7pHf7jT…`](https://explorer.solana.com/address/F7pHf7jT3LDQ4qxgcdiMW5Qsz6cUDA5jrnFg6Hge4d7C?cluster=devnet): $117.8843 at 20:31:26 UTC; proof [`4mpv61ws…`](https://explorer.solana.com/tx/4mpv61wsrcscuCR6ZNPRpeGKUFaTG9DVCp3KJVNbKKMhmaN5pr5qTddrqpAMC7ysCGGRZHG2P4qGk5noLpi3dgNq?cluster=devnet) |
| A touch proven afterwards from the CLI, with no keeper running | Cover [`DCKYB6h8…`](https://explorer.solana.com/address/DCKYB6h8fBDMwMDvxFCrobRpChWgwAoxh1qjaDMyXsVi?cluster=devnet): $117.8635 at 20:55:06 UTC; `cli.ts prove --cover DCKYB6h8… --at 1790802906` posted and proved it ([`4cub33yu…`](https://explorer.solana.com/tx/4cub33yujL42wA5dAcBmW3fsyXjQGA9HLTVpWYnXnRVY7HuwSfTpffVXp1aGsTghd9BPexbWSkztjDyQ2SFv7ia7?cluster=devnet)) |
| A touch the keeper missed while stopped, proven by its sweep from Pyth's history | Cover [`6fNh6aX3…`](https://explorer.solana.com/address/6fNh6aX3gYbiDnqnWAHokpUuK9ztpyBfar1DbEynzgY1?cluster=devnet): $119.724 at 16:39:09 UTC on 3 Oct 2026; the keeper started at 16:51:39 and paid the buyer ([`2MrSbmFF…`](https://explorer.solana.com/tx/2MrSbmFF53qPsY8ZSWkwyGBymtu8Jv5dGQ23EG9y1s1ay5J8gHCwZZ68qVemBBXBNbnduYjZTYQcwqpwHM5vmQco?cluster=devnet)) |
| A settled cover closed and its rent returned | [`5xTQgxXV…`](https://explorer.solana.com/tx/5xTQgxXVb2L8zNWF2dKbamt1kLDgmG6yf3Fo7PTAMuB7ZT47NPxhmssFua5PBS9JGHEdzWBchPt9vm3uFhhyFJm1?cluster=devnet): 1,610,360 lamports back to the buyer of cover `2TMa6eyx…`, whose [page](https://setakiss.vercel.app/covers/2TMa6eyxVXVxToH11PWCA2q8eWrVUrCT6ef9JmgUeaQf) still opens, read from its transactions |

## Check a cover yourself

With `KISS_PROGRAM_ID` and `USDC_MINT` set (the defaults in `.env.example` are the devnet
deployment's):

```bash
node apps/keeper/src/cli.ts show --cover <address>                  # terms, status, deadline
node apps/keeper/src/cli.ts prove --cover <address> --push-feed     # prove with the cluster's push feed (keyless)
node apps/keeper/src/cli.ts prove --cover <address> --at <unix>     # prove with Pyth's update at that second
node apps/keeper/src/cli.ts prove --cover <address> --scan          # search the window so far for a touch
node apps/keeper/src/cli.ts post --at <unix> | --latest [--feed SOL/USD]  # post a signed update and read it back
```

`--at`, `--scan` and `post` need `PYTH_API_KEY`; add `--dry-run` to any `prove` to check without
sending. Proving pays the buyer, whoever proves, and costs the prover only fees (`KEEPER_KEYPAIR`).
A cover's page in the web app has the same keyless button.

## Deploy and initialize

`pnpm ops` runs a deployment. It reads `SOLANA_RPC_URL`, `KISS_PROGRAM_ID` and `USDC_MINT`; the
admin signs with `DEPLOYER_KEYPAIR` (the program's upgrade authority), a maker with
`MAKER_KEYPAIR`, the test mint's authority with `FAUCET_KEYPAIR`. Confirmation is by the cluster's
**genesis hash**, not its URL host: a command that sends a transaction stays read-only unless the
connection reaches a local validator, or you pass `--yes`. A URL that merely masquerades as local
(a copied `.env`, a hijacked provider) is caught because its genesis gives it away, and `--yes` on a
mainnet genesis prints that it is sending to mainnet. A failed genesis read refuses to send rather
than guess. The same functions set up every `pnpm e2e:local` run.

```bash
pnpm program:build                                   # SBPF v2; never a bare `anchor build`
solana program deploy target/deploy/kiss.so --program-id target/deploy/kiss-keypair.json -u devnet
pnpm ops create-mint --yes                           # a test USDC; FAUCET_KEYPAIR is its authority
pnpm ops init --max-payout 1000 --yes                # fixes USDC_MINT forever; checks it first
pnpm ops mint 10000 --to <maker> --yes               # then, as that maker:
MAKER_KEYPAIR=.keys/maker-a.json pnpm ops deposit 10000 --yes
pnpm ops status                                      # Config, and vault = free + escrow (I1)
```

A different program id means a new keypair: `solana-keygen new -o target/deploy/kiss-keypair.json`,
then `anchor keys sync` updates `declare_id!`, `Anchor.toml` and the SDK's `KISS_PROGRAM_ID` needs
the same id. Back up `target/deploy/kiss-keypair.json` outside the repository: a fresh clone
doesn't have it, and it is the only way to deploy the same program id to another cluster.

The admin's only levers:

```bash
pnpm ops pause --yes                                 # stops new fills; proofs, settlement and withdrawals continue
pnpm ops resume --yes
MAKER_KEYPAIR=.keys/maker-a.json pnpm ops withdraw 100 --yes   # a maker moves its own free balance
```

## Host it

The devnet deployment costs $0 (ADR 0016): the makers and the keeper on a VM with Docker and Caddy,
the web app on Vercel's free tier. From the repository root, with `.env` holding the deployment's
values and the Pyth key, and `.keys/` the service keys. Nothing secret is printed, committed or
built into an image.

1. **The makers and the keeper, on the VM.** `SSH_KEY=~/.ssh/<key> deploy/vm/deploy.sh user@<ip>`
   ships the committed tree, writes each service's settings and key into a mode-600 env file on the
   VM, starts the three containers (`deploy/vm/compose.yml`, loopback ports only), adds one site
   block to the VM's Caddy (backed up, validated, reloaded gracefully) and checks every `/health`
   from outside. Its hostname is `<ip-with-dashes>.sslip.io` unless you pass one; run it again to
   deploy a new commit. A failed Compose build/start or any service still unhealthy after 30 probes
   exits nonzero; each probe has a 5-second connection timeout and a 10-second total timeout.
   Success means these health endpoints responded, not a deployed-revision or program attestation.
2. **The web app, on Vercel.** `vercel project add kiss`, then `vercel project update kiss
   --root-directory apps/web --node-version 24.x --framework nextjs --yes` and `vercel link --yes
   --project kiss` at the root; `deploy/vercel-env.sh https://<services host>` sets the production
   environment (the makers under that host; the Pyth key, a keyed RPC URL and the faucet's key as
   sensitive values); then `vercel deploy --prod`. `.vercelignore` keeps `.env`, `.keys/` and build
   output out of the upload. `deploy/vercel-env.sh` sets `NEXT_PUBLIC_SOLANA_CLUSTER`; a production
   build that sets a custom program, mint or RPC without it refuses to build (SECURITY.md S31).
3. **Check it.** `pnpm ops status` with `MAKER_URLS` and `KEEPER_URL` pointing at the hosted
   services, then `pnpm smoke https://<site>`: a real purchase through the site in headless Chrome.

Give the services a provider RPC in `SOLANA_RPC_URL`: the public devnet RPC rate-limits a busy
client within minutes. Browsers never see that URL: with `NEXT_PUBLIC_RPC_RELAY=true` they send
JSON-RPC to the site's `/api/rpc/<cluster>` relay, and `NEXT_PUBLIC_SOLANA_RPC_URL` stays key-free.

## Keep it running

Once a day, or from a scheduler:

```bash
MAKER_URLS=https://<host>/maker-a,https://<host>/maker-b KEEPER_URL=https://<host>/keeper pnpm ops status
```

It exits non-zero when something needs attention:

| Line | Healthy | When it isn't |
|---|---|---|
| I1 | `vault = free + escrow` (or `>`: anyone can send USDC to the vault) | A shortfall that repeats: pause fills (`pnpm ops pause --yes`) and investigate |
| maker | `ok`, the price a few seconds old, `free` well above the payouts you expect | `stale_price`: the price source (Hermes key, mainnet RPC); low `free`: deposit |
| keeper | `ok`, watching the armed covers, fees above 0.05 SOL | Send the keeper SOL; check its `lastError` and the Pyth key |
| faucet | Its SOL float above 0.2 SOL (with `FAUCET_KEYPAIR` set) | Top it up |

The keeper's `/health` also reports `sweep.backlogSecs` (seconds of armed windows not yet checked;
it should drain to 0) and `lastProof.origin` (`live` or `history`). A lapsed Pyth key makes the
keeper's Hermes/sweep unavailable; keyless push-feed polling continues, but is not complete
historical coverage and on devnet moves only every ~5 minutes.

### Keeper coverage and recovery

With Benchmarks, provision `KEEPER_STATE_DIR` **before accepting fills**. Local default:
`.state/keeper`; Compose mounts the persistent `keeper-state` volume at `/app/.state/keeper`,
prepared for the image's nonroot user. Redeploy preserves it. One writer per directory/volume;
independent keepers need independent storage. Never run `docker compose down -v`, delete the
directory, or copy it across deployments while covers are armed. For reset/forked local validators
use a fresh directory, even if genesis and accounts repeat. State is ignored in git/image uploads.

`sweep.persistence` reports checkpoint age, restored count and generic storage errors;
`sweep.recovery` reports conservative request count, cumulative seconds and at-risk cover count.
Health returns 503 before persistence initializes, on corruption/IO/size failures, after ten seconds
without a successful save, or when recovery cannot fit a deadline. `expiredUncheckedSecs` counts
unknown time dropped past deadlines in this process; it is not a payout/coverage receipt. Proving
and settlement continue best-effort while unhealthy. Genesis-read failure permits no restoration;
fix the RPC and restart. Missing first-run state is normal, but a cold long-window replay may not
fit grace. An invalid file requires full recovery, not restoration of fabricated empty gaps.

Default envelope: 60 seconds additional outage, its extra history, 15 seconds per fetch plus
1.2-second spacing, and **60 seconds per cover** for serial proof/submission/confirmation work in
deadline order (busy covers included). Estimates use durable coverage plus newer unknown time,
not unsaved progress; peers are counted separately. `KEEPER_OUTAGE_RESERVE_SECS` (0..86,400) and
`KEEPER_PROOF_RESERVE_SECS` (1..3,600) configure assumptions, not guarantees. Confirm storage
fsync latency, provider completeness/quota on the shared IP, confirmation latency, fees and load;
enforce admission elsewhere or enlarge grace when necessary. Permissionless fills cannot be
refused by this keeper. Cold/lost-state recovery, long outages, oracle omissions, reorgs and blocked
proofs can still lose a touch. The accepted-input durability boundary is successful fsync; process
loss before recording input or persistence failure is outside crash recovery assurances.

Snapshots and journals are strict checksummed JSON, at most 16 MiB each, with 10,000 covers,
100,000 ranges and 100,000 journal records. Excess fails visibly without evicting unknown ranges.
Checksums detect accidental corruption, not a malicious host. No money status, keys or RPC URLs
are persisted. Graceful SIGTERM/SIGINT awaits saves and attempts one final conservative checkpoint;
SIGKILL depends on the prior checkpoint and journal. These storage/health changes were deployed to
the devnet services on 8 Dec 2026: the keeper created `kiss_keeper-state` (a checksummed snapshot
and journal, both owned by the nonroot user) and reports `sweep.persistence.ok` with a fresh age.

## End-to-end checks

- `pnpm e2e:local`: the whole system on an offline Surfpool validator, checked step by step; no
  accounts or keys needed.
- `pnpm e2e:devnet`: against a running deployment (`MAKER_URLS`, `KEEPER_URL`) with a funded buyer
  (`E2E_BUYER_KEYPAIR`): an expiring cover the keeper must settle, and a touch pair 0.1% either side
  of spot. A quiet market can end it without a touch; it then exits 2, never 0.
- `pnpm ops arm --yes`: a pair of 10-minute covers 0.1% either side of spot, to watch one resolve
  (`--market ETH`, `--bps`, `--minutes`, `--payout` and `--side down` change it). The makers need
  `MAKER_MIN_DISTANCE_BPS` at or under the distance.
- `pnpm smoke [url]`: a purchase through the web app in headless Chrome (`CHROME` names the binary
  if it isn't at a usual path).
