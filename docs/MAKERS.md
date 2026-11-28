# Run your own maker

Making is permissionless: any keypair can deposit USDC into the vault and start selling
fully collateralized covers. A maker is one small server (`apps/maker`, ~350 lines) that answers
quote requests with Ed25519-signed quotes; the chain does everything that matters. This is the
kit for running one. The two reference makers, A (fixed σ) and B (EWMA σ), are this same server
with different settings.

What you need:

- a **keypair** (`solana-keygen new -o .keys/my-maker.json`): its public key is your maker
  identity. It signs quotes, deposits and withdrawals — keep it on the host only, and treat it as
  hot (SECURITY.md S21: an attacker holding it can only sell mispriced covers from your deposited
  balance; keep the balance near what you intend to sell, and rotate by withdrawing and
  redepositing under a new key).
- **USDC** on the cover's cluster, deposited through the program so the vault owes it to your
  maker PDA:

  ```bash
  pnpm ops deposit 10000 --yes      # with MAKER_KEYPAIR=.keys/my-maker.json
  ```

- **a price source**: a Pyth API key for Hermes (fast, ~400 ms), or none at all — the keyless
  mainnet push feeds price every ~5 s, and they always run beside Hermes as the fallback
  (PROTOCOL.md §8), so a dead stream degrades rather than stops quoting.

## Run it

```bash
MAKER_KEYPAIR=.keys/my-maker.json pnpm dev:maker    # :8787, or MAKER_PORT=8789 for a second one
```

On a host, the same server runs under Docker behind Caddy ([OPERATIONS.md](OPERATIONS.md) → Host
it). Every setting lives in `.env`; `.env.example` is the complete list with comments. The ones a
quoting strategy cares about:

| Setting | Default | Meaning |
|---|---|---|
| `MAKER_MARKUP_BPS` | 1500 | Ask over the model's fair probability |
| `MAKER_FLOOR_BPS` | 20 | Minimum premium: pays fees and rent, so an hour costs at least 0.2% of payout |
| `MAKER_MAX_PROB` | 0.95 | Refuse (`prob_too_high`) above this fair probability |
| `MAKER_MIN_DISTANCE_BPS` | 50 | Refuse triggers closer than this to spot (`too_close`) |
| `MAKER_MAX_CONF_BPS` | 50 | Refuse when Pyth's confidence is wider than this (`wide_confidence`) |
| `MAKER_MAX_PAYOUT_USDC` | 100 | Refuse payouts above this (`payout_too_large`) |
| `MAKER_MAX_PRICE_AGE_SECS` | 10 | Answer 503 `stale_price` when prices are older |
| `MAKER_VOL_MODE` / `MAKER_VOL_*` | fixed | Fixed σ per feed, or EWMA over the horizon ([PRICING.md](PRICING.md) §5) |

The policy checks and their refusal reasons are normative: [PRICING.md](PRICING.md) §4, with the
exact formula in [PRICING.md](PRICING.md) §3. `GET /health` reports your free balance, price
age, source and clock lag; `pnpm ops status` reads it.

## Why buyers don't have to trust you

A quote is 229 bytes you sign, not a promise in JSON: the buyer's browser decodes the signed
message, checks every field against its own request, and shows the decoded premium
([PROTOCOL.md](PROTOCOL.md) §8). The fill transaction carries the signed bytes to the program,
which verifies the signature itself and escrows **your whole payout** before the cover exists
([ADR 0003](adr/0003-full-collateral-at-fill.md)). You cannot rewrite terms after the fact, sell
cover you haven't collateralized, or touch anyone's payout. You can misprice — that's the risk you
are being paid for — and the buyer can compare you with every other maker, which is the point.

## What you're selling

A one-touch binary contract: your balance escrows `payout − premium` at the fill; you're paid back
if the price never touches, and the escrow goes to the buyer if it does, proven by any signed
Pyth update from inside the window. The fair premium is the exact first-passage probability
([PRICING.md](PRICING.md) §2) times your markup; near the barrier and near expiry the digital
payoff's pin risk is real, which is what `MAKER_MAX_PROB`, the confidence limit and the markup
are for ([PRICING.md](PRICING.md) §7 says why delta hedging is the wrong tool there).

## The API your server speaks

One endpoint pair, fully specified in [PROTOCOL.md](PROTOCOL.md) §8: `POST /quote` (a request in,
a signed quote out, nothing stateful) and `GET /health`. There is no order book, no resting
orders and no state to keep: the chain is the database (ADR 0010), quotes live for ten seconds,
and your server can restart freely.
