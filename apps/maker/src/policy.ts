// The maker's quoting policy (PRICING.md §4), as a pure function: the server supplies the clock,
// the latest price, the volatility and the free balance, so every refusal is unit-testable.
import {
  askFor,
  type Direction,
  type PremiumPolicy,
  premiumFor,
  touchProbability,
} from '@kiss/pricing';
import { fixedToNumber, MAX_WINDOW_SECS, MIN_WINDOW_SECS, type PriceTick } from '@kiss/sdk';

export interface Policy extends PremiumPolicy {
  /** Refuse triggers closer than this to spot, in log-distance basis points. */
  minDistanceBps: number;
  /** Refuse when the latest price's conf/price is wider than this. */
  maxConfBps: number;
  /** Refuse payouts above this, in USDC base units. */
  maxPayout: bigint;
  /** Prices older than this are stale (503). */
  maxPriceAgeSecs: number;
  /** The program's start delay: the window really opens this long after the fill. */
  startDelaySecs: number;
}

export interface CoverRequest {
  direction: Direction;
  /** Fixed point at `expo`. */
  barrier: bigint;
  expo: number;
  windowEnd: number;
  payout: bigint;
}

export type Refusal =
  | 'unsupported_feed'
  | 'stale_price'
  | 'wide_confidence'
  | 'clock_lag'
  | 'barrier_crossed'
  | 'too_close'
  | 'window_out_of_range'
  | 'payout_too_large'
  | 'prob_too_high'
  | 'insufficient_capital';

export interface Priced {
  premium: bigint;
  spot: number;
  sigma: number;
  tSeconds: number;
  fair: number;
  ask: number;
}

/**
 * Checks in PRICING.md §4's order, then prices. `sigma` is undefined for a feed this maker doesn't
 * quote; `free` is the maker's last-read free balance. Both clocks are unix seconds: windows are
 * judged by the cluster's, as the program judges them, and price age by the machine's, because Pyth
 * stamps prices in real time.
 */
export function priceCover(
  request: CoverRequest,
  tick: PriceTick | undefined,
  sigma: number | undefined,
  free: bigint,
  policy: Policy,
  clock: { chain: number; machine: number; stale?: boolean },
): { ok: true; priced: Priced } | { ok: false; reason: Refusal } {
  const now = clock.chain;
  const refuse = (reason: Refusal) => ({ ok: false as const, reason });
  // A chain read too old to trust leaves the clock offset and free balance unknown, exactly like a
  // lagging cluster clock (they are read together): refuse, so no window opens on a stale clock.
  if (clock.stale) return refuse('clock_lag');
  if (sigma === undefined || !tick) return refuse('unsupported_feed');
  if (tick.expo !== request.expo) return refuse('unsupported_feed');
  if (clock.machine - tick.publishTime > policy.maxPriceAgeSecs) return refuse('stale_price');
  if (tick.price <= 0n || tick.conf * 10_000n > BigInt(policy.maxConfBps) * tick.price) {
    return refuse('wide_confidence');
  }
  // Windows open at the cluster's now + the delay, but Pyth stamps in real time: with more lag than
  // the delay, a price published before the fill would count inside the window (SECURITY.md).
  if (clock.machine - clock.chain > policy.startDelaySecs) return refuse('clock_lag');

  const spot = fixedToNumber(tick.price, tick.expo);
  const barrier = fixedToNumber(request.barrier, request.expo);
  const crossed = request.direction === 'down' ? spot <= barrier : spot >= barrier;
  if (crossed) return refuse('barrier_crossed');
  if (Math.abs(Math.log(barrier / spot)) < policy.minDistanceBps / 10_000)
    return refuse('too_close');

  const windowLength = request.windowEnd - (now + policy.startDelaySecs);
  if (windowLength < MIN_WINDOW_SECS || request.windowEnd - now > MAX_WINDOW_SECS) {
    return refuse('window_out_of_range');
  }
  if (request.payout > policy.maxPayout) return refuse('payout_too_large');

  // Maker-safe time: priced from now, though the window opens only after the fill and delay.
  const tSeconds = request.windowEnd - now;
  const fair = touchProbability(spot, barrier, sigma, tSeconds, request.direction);
  if (fair > policy.maxProb) return refuse('prob_too_high');
  const ask = askFor(fair, policy);
  const premium = premiumFor(request.payout, ask);
  if (!(premium > 0n && premium < request.payout)) return refuse('prob_too_high');
  if (request.payout - premium > free) return refuse('insufficient_capital');
  return { ok: true, priced: { premium, spot, sigma, tSeconds, fair, ask } };
}
