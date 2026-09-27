import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { erfc, normalCdf } from '../src/index.ts';
import { N_GRID } from './n-grid.ts';

describe('N(x)', () => {
  it('matches the PRICING.md §2 reference values to 1e-15', () => {
    const reference: Array<[number, number]> = [
      [-8, 6.2209605742718204e-16],
      [-3, 0.0013498980316300957],
      [-1, 0.15865525393145705],
      [0, 0.5],
      [1, 0.84134474606854293],
      [3, 0.9986501019683699],
      [8, 0.99999999999999933],
    ];
    for (const [x, n] of reference) expect(Math.abs(normalCdf(x) - n)).toBeLessThanOrEqual(1e-15);
  });

  it('matches an independent erfc across all three of Cody’s intervals', () => {
    for (const [x, n] of N_GRID) {
      expect(Math.abs(normalCdf(x) - n)).toBeLessThanOrEqual(1e-15);
      if (n > 1e-300) expect(Math.abs(normalCdf(x) - n) / n).toBeLessThanOrEqual(1e-14);
    }
  });

  it('is symmetric and monotone', () => {
    fc.assert(
      fc.property(fc.double({ min: -30, max: 30, noNaN: true }), (x) => {
        expect(Math.abs(normalCdf(x) + normalCdf(-x) - 1)).toBeLessThanOrEqual(2e-16);
        expect(normalCdf(x + 0.01)).toBeGreaterThanOrEqual(normalCdf(x));
      }),
    );
  });

  it('handles the extremes', () => {
    expect(erfc(0)).toBe(1);
    expect(erfc(30)).toBe(0);
    expect(erfc(-30)).toBe(2);
    expect(normalCdf(-40)).toBe(0);
    expect(normalCdf(40)).toBe(1);
  });
});
