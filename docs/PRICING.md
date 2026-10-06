# Pricing

The math that turns a trigger, a window and a volatility into a probability and a premium.
`packages/pricing` implements it as pure functions:
- no I/O, no dependencies;
- float64 in human units, so the makers, the keeper and the browser compute the same numbers from the
  same code (ADR 0013);
- integers only at the edges: premiums in USDC base units, prices in Pyth fixed point.

This document is normative. The golden vectors below come from an independent Python implementation
(Appendix). The TypeScript tests assert them at the stated tolerance.

---

## 1. Definitions

| Symbol | Meaning |
|---|---|
| `S` | Spot: the Pyth aggregate price in human units (`price × 10^expo`) |
| `B` | Barrier (trigger), human units |
| `σ` | Annualized volatility, e.g. 0.60 |
| `t` | Seconds the cover is exposed. For a quote: from now to `windowEnd` (§4, maker-safe). For the UI readout: the chosen window. |
| `T` | `t / 31,536,000` (a 365-day year) |
| `a` | `ln(B / S)` |
| `v` | `σ √T` |
| `h` | `σ² T / 2` |
| `N(x)` | Standard normal CDF |

`Down` asks whether the minimum over the window is at or below `B`; `Up`, whether the maximum is at
or above it.

## 2. Touch probability

**Model.** The price is a geometric Brownian motion with zero drift in price (a martingale), so log
price drifts at `−σ²/2`. The first-passage probability of Brownian motion with drift (the reflection
principle) gives:

```
Down (B < S):  P = N((a + h) / v) + (S / B) · N((a − h) / v)
Up   (B > S):  P = N((−a − h) / v) + (S / B) · N((−a + h) / v)
```

**Edge cases.**

| Case | P |
|---|---|
| Already crossed (`Down` and `S ≤ B`, or `Up` and `S ≥ B`) | 1 |
| Not crossed and `t ≤ 0` | 0 |
| `σ ≤ 0`, non-finite input, or `S, B ≤ 0` | Throw |

The pitch's shortcut `P ≈ 2·N(−|a|/v)` (the driftless reflection principle) is within about 5%
relative for these inputs. **Never quote with it.**

**`N(x)` accuracy.** JavaScript has no `erf`, so implement `N(x) = erfc(−x/√2)/2` with a published
double-precision erfc (for example W. J. Cody's rational approximations) and cite the source in a
comment. Test these reference values to 1e-15 absolute:

| x | N(x) |
|---|---|
| −8 | 6.2209605742718204e-16 |
| −3 | 0.0013498980316300957 |
| −1 | 0.15865525393145705 |
| 0 | 0.5 |
| 1 | 0.84134474606854293 |
| 3 | 0.9986501019683699 |
| 8 | 0.99999999999999933 |

### Golden vectors: assert to 1e-9 absolute

| ID | Case | S | B | σ | t (s) | Dir | P (exact) | Driftless (reference only) |
|---|---|---|---|---|---|---|---|---|
| P1 | 10x SOL long, 24 h | 200 | 182 | 0.60 | 86,400 | down | 0.0028020658 | 0.0026732804 |
| P2 | 10x SOL long, 7 d | 200 | 182 | 0.60 | 604,800 | down | 0.2686101356 | 0.2563630827 |
| P3 | 20x SOL long, 24 h | 200 | 191 | 0.60 | 86,400 | down | 0.1459270299 | 0.1426173186 |
| P4 | 5x SOL long, 7 d | 200 | 162 | 0.60 | 604,800 | down | 0.0124488199 | 0.0112117768 |
| P5 | 10x SOL short, 24 h | 200 | 218 | 0.60 | 86,400 | up | 0.0058123175 | 0.0060688582 |
| P6 | 10x BTC long, 3 d | 100,000 | 91,000 | 0.45 | 259,200 | down | 0.0217938716 | 0.0207934312 |
| P7 | Demo, −0.15%, 10 min | 200 | 199.70 | 0.60 | 600 | down | 0.5666773905 | 0.5662523958 |
| P8 | Demo, +0.15%, 10 min | 200 | 200.30 | 0.60 | 600 | up | 0.5664096332 | 0.5668344542 |
| P9 | Already crossed | 200 | 201 | 0.60 | 3,600 | down | 1 | — |
| P10 | Zero time | 200 | 182 | 0.60 | 0 | down | 0 | — |

Properties to test with fast-check:
- `0 ≤ P ≤ 1`.
- `P` rises with `σ` and with `t`, and falls as the barrier moves away from spot.
- `P` approaches 1 as the barrier approaches spot from the uncrossed side.
- `P` is 0 at `t = 0` for any uncrossed barrier.

## 3. From probability to premium

```
fair    = P(S, B, σ, t)
refuse  if fair > maxProb                                   → 409 prob_too_high
ask     = min(maxProb, fair × (1 + markupBps / 10,000) + floorBps / 10,000)
premium = ceil(payoutUnits × ask)                           (USDC base units; maker-safe rounding)
refuse  unless 0 < premium < payoutUnits
```

`payoutUnits × ask` is computed in float64 and then `ceil`ed. That is exact enough while
`payoutUnits ≤ 2^53`, and the program's `max_payout` keeps it far below. Convert to `bigint` only
after the `ceil`.

**Defaults** (from `.env.example`): `markupBps` 1,500, `floorBps` 20, `maxProb` 0.95. The floor pays
for transaction fees and rent, and makes an hour of cover cost at least 0.2% of the payout.

Golden premiums at the defaults, payout 100 USDC = 100,000,000 units, asserted exactly:

| ID | fair | ask | premium (units) | In USDC |
|---|---|---|---|---|
| P1 | 0.0028020658 | 0.0052223757 | 522,238 | 0.522238 |
| P2 | 0.2686101356 | 0.3109016559 | 31,090,166 | 31.090166 |
| P3 | 0.1459270299 | 0.1698160844 | 16,981,609 | 16.981609 |
| P7 | 0.5666773905 | 0.6536789990 | 65,367,900 | 65.367900 |

## 4. Maker quoting policy

`apps/maker` checks these in order and refuses with the given reason (HTTP 409 unless noted):

1. The feed isn't configured, or the tick's exponent isn't the request's → `unsupported_feed`.
2. The latest Pyth price is older than `MAKER_MAX_PRICE_AGE_SECS` (default 10 s, because the keyless
   push feeds update every ~5 s) by the machine clock, since Pyth stamps prices in real time →
   **503** `stale_price`. Its `conf/price` above
   `MAKER_MAX_CONF_BPS` → `wide_confidence`. The cluster's clock lags this machine's by more than
   the start delay → `clock_lag`: a window opens at the fill's cluster time plus the delay, but Pyth
   stamps prices in real time, so with that much lag a price published before the fill would count
   inside the window (SECURITY.md, "Cluster clock lag").
3. The barrier is already crossed → `barrier_crossed`.
4. `|ln(B/S)| < MAKER_MIN_DISTANCE_BPS / 10,000` → `too_close`.
5. The window, measured from the cluster's now (its `Clock`, as the program measures it) + the start
   delay (read from the on-chain Config every 5 s, like the free balance) to `windowEnd`, is under 60 s or over 30 days → `window_out_of_range`.
6. The payout is above `MAKER_MAX_PAYOUT_USDC` → `payout_too_large`.
7. `fair > MAKER_MAX_PROB` → `prob_too_high` (also if the premium isn't strictly inside
   `(0, payout)`, which a valid policy never produces).
8. `payout − premium` above the maker's last-read free balance → `insufficient_capital`.

**Maker-safe `t`.** The quote is priced from the cluster's **now** to `windowEnd`. The real window starts later, at
the fill plus the start delay, so the maker never under-prices by the quote's latency.

## 5. Volatility

- **Maker A: fixed.** `MAKER_VOL_SOL` = 0.65, `MAKER_VOL_ETH` = 0.60, `MAKER_VOL_BTC` = 0.45, from
  env.
- **Maker B: EWMA of one-minute log returns from Pyth ticks.** At each minute boundary take the latest
  price `p_i`, then:

  ```
  r_i   = ln(p_i / p_{i−1})
  var_i = λ · var_{i−1} + (1 − λ) · r_i²          λ = 0.998
  var_0 = σ_fixed² / 525,600                        (525,600 minutes a year)
  σ     = clamp(√(var · 525,600), 0.20, 3.00)
  ```

  Until 30 returns are collected, Maker B quotes with `σ_fixed`.

  **Over the cover's horizon.** Volatility mean-reverts, so Maker B prices a cover of `T` seconds
  with the average variance it expects over `T`: the EWMA now, decaying toward `σ_fixed` at the
  EWMA's own memory, `τ = 60 / (1 − λ)` seconds (500 minutes at λ 0.998):

  ```
  x   = T / τ
  σ_T = √( σ_fixed² + (σ² − σ_fixed²) · (1 − e^−x) / x )      σ_T = σ when T ≤ 0
  ```

  A 10-minute cover is priced on the minute-by-minute volatility of the last hours; a day mostly,
  and a week almost entirely, on the long run. Without it, a quiet night put maker B's σ at its 20%
  floor and priced 24 hours of SOL 5% under spot at 0.04 USDC per 10 of payout, against maker A's
  1.57 and the model's 13.5% chance (3 Oct): the one-minute volatility of a quiet afternoon says
  little about the next day.

  Golden vectors, `σ_fixed` 0.55, λ 0.998, assert to 1e-9:

  | σ now | T | σ_T |
  |---|---|---|
  | 0.20 | 600 s | 0.206416053521 |
  | 0.20 | 86,400 s | 0.465264028702 |
  | 0.20 | 604,800 s | 0.538032681804 |
  | 1.20 | 3,600 s | 1.172348082675 |
  | 1.20 | 86,400 s | 0.821762736793 |
  | 0.55 | 86,400 s | 0.550000000000 |

  **Why λ = 0.998.** Its half-life is about 346 one-minute returns (5.8 hours), the scale of the
  covers it prices (an hour to a week). RiskMetrics' 0.94 is a decay for *daily* returns: on minutes
  its half-life is 11 minutes, so a quiet quarter-hour sets the price of a day. On 1 Oct a quiet
  night took maker B to σ 30% under it, and a 24-hour cover 5% under spot to 0.03 USDC per 10 of
  payout, against maker A's 1.57.

Golden EWMA vectors, `σ_fixed` 0.65, before clamping, assert to 1e-9:

| Prices, one per minute | σ at λ 0.998 (quoting) | σ at λ 0.94 (the recursion check) |
|---|---|---|
| 200.00, 200.50, 199.80, 200.90, 200.10, 199.50 | 0.703787774512 | 1.542816029322 |
| 200.00 × 6 (flat) | 0.646754873375 (= 0.65 · 0.998^2.5) | 0.556843289862 (= 0.65 · 0.94^2.5) |

Two makers with different volatility models is the point of the RFQ: their premiums differ, and
the buyer takes the cheaper one.

## 6. Liquidation probability: the UI readout

For a position with liquidation price `L` and buffer `β`:
- **Long:** trigger `B = L · (1 + β)`, direction `Down`.
- **Short:** trigger `B = L · (1 − β)`, direction `Up`.

The default buffer `β` = 0.005 makes the cover trip a little before the venue liquidates. Jupiter's
primary oracle is Edge by Chaos Labs, not Pyth, and borrow fees move `L` toward the mark over time.

Show `P(S, B, σ, t)` for `t` ∈ {1 h, 24 h, 3 d, 7 d}. Always print the σ used and "model: no drift".
Reference table (S = 200, σ = 0.60, `Down`, triggers at the liquidation price with no buffer):

| Position (trigger) | 1 h | 24 h | 3 d | 7 d |
|---|---|---|---|---|
| 5x long ($162) | < 0.0001% | < 0.0001% | 0.0119% | 1.2449% |
| 10x long ($182) | < 0.0001% | 0.2802% | 8.6939% | 26.8610% |
| 20x long ($191) | < 0.0001% | 14.5927% | 40.6477% | 59.2802% |

And the default-policy premium per 100 USDC payout:

| Position | 1 h | 24 h | 3 d | 7 d |
|---|---|---|---|---|
| 5x long | $0.20 | $0.20 | $0.21 | $1.63 |
| 10x long | $0.20 | $0.52 | $10.20 | $31.09 |
| 20x long | $0.20 | $16.98 | $46.94 | $68.37 |

Copy, for the 10x long with the default buffer (trigger 182 × 1.005 = $182.91): "Chance SOL
touches $182.91 in the next 24 h: 0.47% (σ 60%, no drift)." The buffer costs something: 0.47%
against 0.28% at the bare liquidation price.

## 7. Maker delta and suggested hedge (display only)

- **Value.** Per unit of payout, a cover is worth `P`. A maker who sold `payout` USDC of cover holds
  `−payout · P(S)`.
- **Delta.** Its delta in asset units is `−payout · dP/dS`, computed by central difference with
  `h = S · 1e-5`.
- **Hedge.** For a `Down` cover `dP/dS < 0`, so the maker is **long** the asset. The suggested hedge
  is a short perp of `payout · |dP/dS|` units.

Golden deltas (per $1 of spot), assert to 1e-6 relative:

| ID | dP/dS | Maker delta for a 100 USDC payout | Suggested hedge |
|---|---|---|---|
| P1 | −0.0014588734 | +0.1459 SOL | Short 0.146 SOL-PERP (~$29) |
| P3 | −0.0440082275 | +4.4008 SOL | Short 4.40 SOL-PERP (~$880) |
| P7 | −1.2926949720 | +129.27 SOL | Short 129 SOL-PERP (~$25,900) |

P7 is the warning. Near the barrier and near expiry, the delta hedge for a $100 payout is a $25,900
position that flips as the price moves. That's the pin risk of a digital payoff. A delta hedge is a
poor tool there, which is why makers price with a markup rather than hedge, and why the UI shows the
hedge as information and never executes it.

## 8. What the model ignores

- **Jumps and fat tails.** Crypto gaps down. Makers compensate with markup; a production maker would
  use jump-diffusion or empirical first-passage tables.
- **Drift.** Funding and momentum are ignored; the price is a martingale.
- **Discrete ticks.** A cover only sees published Pyth aggregate ticks. The continuous formula
  slightly overstates the touch probability; the Broadie-Glasserman correction (shift the barrier by
  `0.5826 · σ · √Δt`) is negligible at sub-second ticks. It isn't where the keeper sees only a
  sponsored push feed that moves every ~5 minutes (devnet without a Pyth key): at σ 65% the shift
  is ~0.12%, so a trigger 0.1% from spot is provable about as often as one 0.22% away, and buyers
  pay above the provable chance. Test money only; mainnet's feed moves every ~5 s.
- **Basis and drift of the liquidation price.** Venue oracle versus Pyth, and borrow fees over long
  windows. The UI says so beside the number.
- **Implied volatility.** Solana has no options market to calibrate to. σ is a maker input, and it's
  shown to the buyer.

---

## Appendix: provenance (Python 3, stdlib only)

<details>
<summary><code>vectors.py</code>: P1–P10, premiums, deltas, EWMA</summary>

```python
import math
N = lambda x: 0.5 * math.erfc(-x / math.sqrt(2))
YEAR = 365 * 86400

def touch(S, B, sigma, t_secs, direction):
    T = t_secs / YEAR
    if (direction == 'down' and S <= B) or (direction == 'up' and S >= B): return 1.0
    if T <= 0: return 0.0
    a, v, h = math.log(B / S), sigma * math.sqrt(T), sigma * sigma * T / 2
    if direction == 'down': return N((a + h) / v) + (S / B) * N((a - h) / v)
    return N((-a - h) / v) + (S / B) * N((-a + h) / v)

def premium(payout_units, fair, markup_bps=1500, floor_bps=20, max_prob=0.95):
    ask = min(max_prob, fair * (1 + markup_bps / 1e4) + floor_bps / 1e4)
    return ask, math.ceil(payout_units * ask)

def delta(S, B, sigma, t, d):
    h = S * 1e-5
    return (touch(S + h, B, sigma, t, d) - touch(S - h, B, sigma, t, d)) / (2 * h)

def ewma(prices, sigma0, lam=0.998, per_year=525600):
    var = sigma0 ** 2 / per_year
    for a, b in zip(prices, prices[1:]):
        r = math.log(b / a); var = lam * var + (1 - lam) * r * r
    return math.sqrt(var * per_year)

def term_sigma(now, long, t_secs, lam=0.998):
    x = t_secs / (60 / (1 - lam))
    if x <= 0: return now
    return math.sqrt(long * long + (now * now - long * long) * (1 - math.exp(-x)) / x)

print(f"{touch(200, 182, 0.6, 86400, 'down'):.10f}")          # P1 0.0028020658
print(premium(100_000_000, touch(200, 182, 0.6, 86400, 'down')))  # (0.0052223757…, 522238)
print(f"{delta(200, 182, 0.6, 86400, 'down'):.10f}")          # -0.0014588734
print(f"{ewma([200, 200.5, 199.8, 200.9, 200.1, 199.5], 0.65):.12f}")  # 0.703787774512
print(f"{ewma([200, 200.5, 199.8, 200.9, 200.1, 199.5], 0.65, 0.94):.12f}")  # 1.542816029322
print(f"{term_sigma(0.2, 0.55, 86400):.12f}")                   # 0.465264028702
```

</details>
