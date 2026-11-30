import { describe, expect, it } from 'vitest';
import { priceReference } from '../src/lib/price-reference.ts';

describe('priceReference', () => {
  it('matches the P1 golden vector: the default ask is exactly 522,238 units', () => {
    const ref = priceReference({
      spot: 200,
      barrier: 182,
      sigma: 0.6,
      seconds: 86_400,
      direction: 'down',
      payout: 100_000_000n,
      premium: 522_238n,
    });
    expect(ref).toBeDefined();
    expect(ref?.defaultPremium).toBe(522_238n);
    expect(ref?.delta).toBe(0n);
    expect(ref?.fair).toBeCloseTo(0.0028020658, 9);
  });

  it('names a quote above the default ask', () => {
    const ref = priceReference({
      spot: 200,
      barrier: 182,
      sigma: 0.6,
      seconds: 86_400,
      direction: 'down',
      payout: 100_000_000n,
      premium: 600_000n,
    });
    expect(ref?.delta).toBe(77_762n);
    expect(ref?.label).toContain('above the default ask');
    expect(ref?.deltaBps).toBeGreaterThan(0);
  });

  it('names a quote below the default ask', () => {
    const ref = priceReference({
      spot: 200,
      barrier: 182,
      sigma: 0.6,
      seconds: 86_400,
      direction: 'down',
      payout: 100_000_000n,
      premium: 400_000n,
    });
    expect(ref?.delta).toBe(-122_238n);
    expect(ref?.label).toContain('below the default ask');
    expect(ref?.deltaBps).toBeLessThan(0);
  });

  it('never fabricates a reference without a live spot', () => {
    expect(
      priceReference({
        spot: 0,
        barrier: 182,
        sigma: 0.6,
        seconds: 86_400,
        direction: 'down',
        payout: 100_000_000n,
        premium: 500_000n,
      }),
    ).toBeUndefined();
  });
});
