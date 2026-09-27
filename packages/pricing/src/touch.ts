/** Seconds in the 365-day year that annualizes σ (PRICING.md §1). */
export const YEAR_SECONDS = 31_536_000;

/** `down` asks whether the minimum over the window reaches the barrier; `up`, the maximum. */
export type Direction = 'down' | 'up';

import { normalCdf } from './normal.ts';

/**
 * The chance that a zero-drift geometric Brownian motion starting at `spot` touches `barrier`
 * within `tSeconds`, by the exact first-passage formula (PRICING.md §2). Never quote with the
 * driftless shortcut 2·N(−|a|/v).
 */
export function touchProbability(
  spot: number,
  barrier: number,
  sigma: number,
  tSeconds: number,
  direction: Direction,
): number {
  if (![spot, barrier, sigma, tSeconds].every(Number.isFinite)) {
    throw new RangeError('touchProbability: inputs must be finite');
  }
  if (sigma <= 0) throw new RangeError('touchProbability: sigma must be positive');
  if (spot <= 0 || barrier <= 0) {
    throw new RangeError('touchProbability: spot and barrier must be positive');
  }
  if (direction === 'down' ? spot <= barrier : spot >= barrier) return 1;
  if (tSeconds <= 0) return 0;

  const T = tSeconds / YEAR_SECONDS;
  const a = Math.log(barrier / spot);
  const v = sigma * Math.sqrt(T);
  const h = (sigma * sigma * T) / 2;
  const p =
    direction === 'down'
      ? normalCdf((a + h) / v) + (spot / barrier) * normalCdf((a - h) / v)
      : normalCdf((-a - h) / v) + (spot / barrier) * normalCdf((-a + h) / v);
  return Math.min(1, Math.max(0, p));
}
