import { describe, expect, it } from 'vitest';
import { askFor, checkPolicy, DEFAULT_POLICY, premiumFor, touchProbability } from '../src/index.ts';

// PRICING.md §3, payout 100 USDC, default policy: premiums asserted exactly.
const GOLDEN: Array<[string, number, number, number, number, number, bigint]> = [
  ['P1', 182, 0.6, 86_400, 0.0028020658, 0.0052223757, 522_238n],
  ['P2', 182, 0.6, 604_800, 0.2686101356, 0.3109016559, 31_090_166n],
  ['P3', 191, 0.6, 86_400, 0.1459270299, 0.1698160844, 16_981_609n],
  ['P7', 199.7, 0.6, 600, 0.5666773905, 0.653678999, 65_367_900n],
];

describe('premium', () => {
  it.each(GOLDEN)('%s: exact premium', (_id, barrier, sigma, t, fair, ask, premium) => {
    const p = touchProbability(200, barrier, sigma, t, 'down');
    expect(Math.abs(p - fair)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(askFor(p) - ask)).toBeLessThanOrEqual(1e-9);
    expect(premiumFor(100_000_000n, askFor(p))).toBe(premium);
  });

  it('caps the ask at maxProb', () => {
    expect(askFor(0.99)).toBe(0.95);
    expect(premiumFor(100_000_000n, askFor(1))).toBe(95_000_000n);
  });

  it('charges the floor for a zero-probability cover', () => {
    expect(askFor(0)).toBeCloseTo(0.002, 15);
    expect(premiumFor(1_000_000n, askFor(0))).toBe(2_000n);
  });

  it('rounds up, never down', () => {
    expect(premiumFor(3n, 0.1)).toBe(1n);
    expect(premiumFor(1_000_000n, 0.0000001)).toBe(1n);
  });

  it('refuses payouts it cannot price exactly', () => {
    expect(() => premiumFor(0n, 0.1)).toThrow(RangeError);
    expect(() => premiumFor(2n ** 53n, 0.1)).toThrow(RangeError);
    expect(() => premiumFor(1n, Number.NaN)).toThrow(RangeError);
  });

  it('validates a policy so a premium is always strictly inside (0, payout)', () => {
    expect(() => checkPolicy(DEFAULT_POLICY)).not.toThrow();
    expect(() => checkPolicy({ ...DEFAULT_POLICY, floorBps: 0 })).toThrow(RangeError);
    expect(() => checkPolicy({ ...DEFAULT_POLICY, maxProb: 1 })).toThrow(RangeError);
    expect(() => checkPolicy({ ...DEFAULT_POLICY, markupBps: -1 })).toThrow(RangeError);
  });
});
