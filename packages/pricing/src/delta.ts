import { type Direction, touchProbability } from './touch.ts';

/** dP/dS by central difference with h = S·1e-5 (PRICING.md §7). */
export function touchDelta(
  spot: number,
  barrier: number,
  sigma: number,
  tSeconds: number,
  direction: Direction,
): number {
  const h = spot * 1e-5;
  return (
    (touchProbability(spot + h, barrier, sigma, tSeconds, direction) -
      touchProbability(spot - h, barrier, sigma, tSeconds, direction)) /
    (2 * h)
  );
}

/**
 * A maker who sold `payoutUsd` of cover holds −payout·P: its delta, in asset units, is
 * −payout·dP/dS. Positive (long the asset) for a `down` cover, so the suggested hedge is a short
 * perp of that size. Display only: Kiss never executes a hedge.
 */
export function makerDelta(payoutUsd: number, dPdS: number): number {
  return -payoutUsd * dPdS;
}
