import { describe, expect, it } from 'vitest';
import { makerDelta, touchDelta } from '../src/index.ts';

// PRICING.md §7, per $1 of spot, to 1e-6 relative.
const GOLDEN: Array<[string, number, number, number, number, number]> = [
  ['P1', 182, 86_400, -0.0014588734, 0.1459, 29],
  ['P3', 191, 86_400, -0.0440082275, 4.4008, 880],
  ['P7', 199.7, 600, -1.292694972, 129.27, 25_900],
];

describe('delta', () => {
  it.each(GOLDEN)('%s', (_id, barrier, t, dPdS, delta, hedgeUsd) => {
    const d = touchDelta(200, barrier, 0.6, t, 'down');
    expect(Math.abs(d - dPdS) / Math.abs(dPdS)).toBeLessThanOrEqual(1e-6);
    // A maker who sold 100 USDC of cover is long this much SOL; the hedge is a short that size.
    const long = makerDelta(100, d);
    expect(long).toBeGreaterThan(0);
    // The spec's display values are rounded.
    expect(Math.abs(long - delta) / delta).toBeLessThan(1e-3);
    expect(Math.abs(long * 200 - hedgeUsd) / hedgeUsd).toBeLessThan(0.02);
  });

  it('is negative for up covers the other way round', () => {
    expect(touchDelta(200, 218, 0.6, 86_400, 'up')).toBeGreaterThan(0);
  });
});
