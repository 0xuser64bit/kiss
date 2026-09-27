import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type Direction, touchProbability } from '../src/index.ts';

// PRICING.md §2 golden vectors, from the independent Python implementation (its appendix).
const GOLDEN: Array<[string, number, number, number, number, Direction, number]> = [
  ['P1', 200, 182, 0.6, 86_400, 'down', 0.0028020658],
  ['P2', 200, 182, 0.6, 604_800, 'down', 0.2686101356],
  ['P3', 200, 191, 0.6, 86_400, 'down', 0.1459270299],
  ['P4', 200, 162, 0.6, 604_800, 'down', 0.0124488199],
  ['P5', 200, 218, 0.6, 86_400, 'up', 0.0058123175],
  ['P6', 100_000, 91_000, 0.45, 259_200, 'down', 0.0217938716],
  ['P7', 200, 199.7, 0.6, 600, 'down', 0.5666773905],
  ['P8', 200, 200.3, 0.6, 600, 'up', 0.5664096332],
  ['P9', 200, 201, 0.6, 3_600, 'down', 1],
  ['P10', 200, 182, 0.6, 0, 'down', 0],
];

describe('touchProbability', () => {
  it.each(GOLDEN)('%s matches to 1e-9', (_id, s, b, sigma, t, dir, p) => {
    expect(Math.abs(touchProbability(s, b, sigma, t, dir) - p)).toBeLessThanOrEqual(1e-9);
  });

  it('is 1 when already crossed, in either direction', () => {
    expect(touchProbability(200, 200, 0.6, 3600, 'down')).toBe(1);
    expect(touchProbability(200, 200, 0.6, 3600, 'up')).toBe(1);
    expect(touchProbability(200, 199, 0.6, 0, 'up')).toBe(1);
  });

  it('throws on sigma ≤ 0, non-finite inputs and non-positive prices', () => {
    expect(() => touchProbability(200, 182, 0, 3600, 'down')).toThrow(RangeError);
    expect(() => touchProbability(200, 182, -0.1, 3600, 'down')).toThrow(RangeError);
    expect(() => touchProbability(Number.NaN, 182, 0.6, 3600, 'down')).toThrow(RangeError);
    expect(() => touchProbability(200, 182, 0.6, Number.POSITIVE_INFINITY, 'down')).toThrow();
    expect(() => touchProbability(0, 182, 0.6, 3600, 'down')).toThrow(RangeError);
    expect(() => touchProbability(200, -1, 0.6, 3600, 'down')).toThrow(RangeError);
  });

  const spot = fc.double({ min: 1, max: 200_000, noNaN: true });
  const ratio = fc.double({ min: 0.5, max: 0.9999, noNaN: true });
  const sigma = fc.double({ min: 0.05, max: 3, noNaN: true });
  const t = fc.integer({ min: 1, max: 30 * 86_400 });

  it('stays in [0, 1]', () => {
    fc.assert(
      fc.property(spot, ratio, sigma, t, fc.boolean(), (s, r, v, secs, down) => {
        const p = down
          ? touchProbability(s, s * r, v, secs, 'down')
          : touchProbability(s, s / r, v, secs, 'up');
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('rises with sigma and with time, and falls as the barrier moves away', () => {
    fc.assert(
      fc.property(spot, ratio, sigma, t, (s, r, v, secs) => {
        const p = touchProbability(s, s * r, v, secs, 'down');
        expect(touchProbability(s, s * r, v * 1.1, secs, 'down')).toBeGreaterThanOrEqual(p - 1e-15);
        expect(touchProbability(s, s * r, v, secs * 2, 'down')).toBeGreaterThanOrEqual(p - 1e-15);
        expect(touchProbability(s, s * r * 0.99, v, secs, 'down')).toBeLessThanOrEqual(p + 1e-15);
        expect(touchProbability(s, s / r, v, secs, 'up')).toBeGreaterThanOrEqual(0);
        expect(touchProbability(s, (s / r) * 1.01, v, secs, 'up')).toBeLessThanOrEqual(
          touchProbability(s, s / r, v, secs, 'up') + 1e-15,
        );
      }),
    );
  });

  it('approaches 1 as the barrier approaches spot from the uncrossed side', () => {
    fc.assert(
      fc.property(spot, sigma, t, (s, v, secs) => {
        expect(touchProbability(s, s * (1 - 1e-12), v, secs, 'down')).toBeGreaterThan(0.999);
        expect(touchProbability(s, s * (1 + 1e-12), v, secs, 'up')).toBeGreaterThan(0.999);
      }),
    );
  });

  it('is 0 at t = 0 for any uncrossed barrier', () => {
    fc.assert(
      fc.property(spot, ratio, sigma, (s, r, v) => {
        expect(touchProbability(s, s * r, v, 0, 'down')).toBe(0);
        expect(touchProbability(s, s / r, v, 0, 'up')).toBe(0);
      }),
    );
  });
});
