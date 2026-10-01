import { describe, expect, it } from 'vitest';
import { clampSigma, EWMA_LAMBDA, EWMA_MIN_RETURNS, ewmaSigma, ewmaTracker } from '../src/index.ts';

describe('EWMA σ (PRICING.md §5)', () => {
  const wiggle = [200, 200.5, 199.8, 200.9, 200.1, 199.5];
  const flatPrices = [200, 200, 200, 200, 200, 200];

  it('matches the golden vectors to 1e-9: the recursion at λ 0.94', () => {
    expect(Math.abs(ewmaSigma(wiggle, 0.65, 0.94) - 1.542816029322)).toBeLessThanOrEqual(1e-9);
    const flat = ewmaSigma(flatPrices, 0.65, 0.94);
    expect(Math.abs(flat - 0.556843289862)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(flat - 0.65 * 0.94 ** 2.5)).toBeLessThanOrEqual(1e-12);
  });

  it('quotes with λ 0.998, a half-life of about 5.8 hours of minute returns', () => {
    expect(EWMA_LAMBDA).toBe(0.998);
    expect(Math.abs(ewmaSigma(wiggle, 0.65) - 0.703787774512)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(ewmaSigma(flatPrices, 0.65) - 0.646754873375)).toBeLessThanOrEqual(1e-9);
    expect(Math.log(0.5) / Math.log(EWMA_LAMBDA)).toBeCloseTo(346.2, 1);
  });

  it('clamps to [0.20, 3.00]', () => {
    expect(clampSigma(0.01)).toBe(0.2);
    expect(clampSigma(9)).toBe(3);
    expect(clampSigma(0.7)).toBe(0.7);
  });

  it('quotes the fixed σ until 30 returns, then the clamped EWMA of minute closes', () => {
    const tracker = ewmaTracker(0.65);
    const closes: number[] = [];
    let t = 1_790_000_000 - (1_790_000_000 % 60);
    for (let minute = 0; minute <= EWMA_MIN_RETURNS + 1; minute++) {
      const close = 200 * (1 + 0.002 * Math.sin(minute));
      // Several ticks per minute: only the last counts.
      tracker.onPrice(close * 1.01, t + 5);
      tracker.onPrice(close, t + 59);
      closes.push(close);
      t += 60;
      if (minute < EWMA_MIN_RETURNS) expect(tracker.sigma()).toBe(0.65);
    }
    // The last minute has no successor yet, so it isn't a close.
    tracker.onPrice(1, t + 1);
    expect(tracker.returns()).toBe(closes.length - 1);
    expect(tracker.sigma()).toBeCloseTo(clampSigma(ewmaSigma(closes, 0.65)), 12);
  });

  it('ignores ticks that go back in time or are not positive', () => {
    const tracker = ewmaTracker(0.65);
    tracker.onPrice(200, 120);
    tracker.onPrice(100, 60);
    tracker.onPrice(-5, 200);
    tracker.onPrice(201, 185); // minute 2 closes at 200
    expect(tracker.returns()).toBe(0);
    tracker.onPrice(202, 250); // minute 3 closes at 201: one return
    expect(tracker.returns()).toBe(1);
  });
});
