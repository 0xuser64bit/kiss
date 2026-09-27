import { describe, expect, it } from 'vitest';
import { askFor, premiumFor, READOUT_WINDOWS, touchProbability, triggerFor } from '../src/index.ts';

const percent = (p: number) => (p < 1e-6 ? '< 0.0001%' : `${(p * 100).toFixed(4)}%`);
const dollars = (p: number) => `$${(Number(premiumFor(100_000_000n, askFor(p))) / 1e6).toFixed(2)}`;

describe('liquidation readout (PRICING.md §6)', () => {
  it('puts the trigger just before the liquidation price', () => {
    expect(triggerFor(182, 'long')).toEqual({ barrier: 182 * 1.005, direction: 'down' });
    expect(triggerFor(218, 'short')).toEqual({ barrier: 218 * 0.995, direction: 'up' });
    expect(() => triggerFor(0, 'long')).toThrow(RangeError);
    expect(() => triggerFor(182, 'long', 1)).toThrow(RangeError);
  });

  it('reproduces the reference probability and premium tables', () => {
    const table = [
      [162, ['< 0.0001%', '< 0.0001%', '0.0119%', '1.2449%'], ['$0.20', '$0.20', '$0.21', '$1.63']],
      [
        182,
        ['< 0.0001%', '0.2802%', '8.6939%', '26.8610%'],
        ['$0.20', '$0.52', '$10.20', '$31.09'],
      ],
      [
        191,
        ['< 0.0001%', '14.5927%', '40.6477%', '59.2802%'],
        ['$0.20', '$16.98', '$46.94', '$68.37'],
      ],
    ] as const;
    for (const [liq, probs, premiums] of table) {
      const ps = READOUT_WINDOWS.map((w) => touchProbability(200, liq, 0.6, w.seconds, 'down'));
      expect(ps.map(percent)).toEqual(probs);
      expect(ps.map(dollars)).toEqual(premiums);
    }
  });

  it('matches the copy for a 10x long with the default buffer', () => {
    const { barrier } = triggerFor(182, 'long');
    expect(barrier.toFixed(2)).toBe('182.91');
    expect((touchProbability(200, barrier, 0.6, 86_400, 'down') * 100).toFixed(2)).toBe('0.47');
  });
});
