import { askFor, DEFAULT_POLICY, premiumFor, touchProbability } from '@kiss/pricing';
import { describe, expect, it } from 'vitest';
import {
  confidencePercent,
  coverTermsFor,
  formatConfidencePercent,
  ladderLevels,
  premiumForChance,
  pricingPoint,
  roundedTrigger,
  vaultRelation,
} from '../src/lib/landing.ts';

describe('coverTermsFor', () => {
  it('puts a long trigger 0.5% above the liquidation price', () => {
    const terms = coverTermsFor(200, 10, 'long');
    expect(terms.liquidation).toBeCloseTo(180.68, 6);
    expect(terms.trigger).toBe(181.59);
    expect(terms.direction).toBe('down');
  });

  it('puts a short trigger 0.5% below the liquidation price', () => {
    const terms = coverTermsFor(200, 10, 'short');
    expect(terms.liquidation).toBeCloseTo(219.32, 6);
    expect(terms.trigger).toBe(218.22);
    expect(terms.direction).toBe('up');
  });

  it('keeps the buffer when rounding to cents', () => {
    expect(roundedTrigger(181.5834, 'down')).toBe(181.59);
    expect(roundedTrigger(218.2234, 'up')).toBe(218.22);
  });
});

describe('ladderLevels', () => {
  it('reads a long from spot down to liquidation, with chances falling with price', () => {
    const rows = ladderLevels(200, 181.59, 180.68, 'down', 0.6, 86_400);
    expect(rows.map((r) => r.kind)).toEqual([
      'spot',
      'level',
      'level',
      'level',
      'trigger',
      'liquidation',
    ]);
    expect(rows.map((r) => r.price)).toEqual([...rows.map((r) => r.price)].sort((a, b) => b - a));
    const [a, b, c] = rows.filter((r) => r.kind === 'level').map((r) => r.chance);
    const trigger = rows.find((r) => r.kind === 'trigger')?.chance;
    expect(a).toBeGreaterThan(b ?? 0);
    expect(b).toBeGreaterThan(c ?? 0);
    expect(c).toBeGreaterThan(trigger ?? 0);
    expect(trigger).toBe(touchProbability(200, 181.59, 0.6, 86_400, 'down'));
  });

  it('mirrors the ladder for a short: liquidation at the top, spot at the bottom', () => {
    const rows = ladderLevels(200, 218.22, 219.32, 'up', 0.6, 86_400);
    expect(rows.map((r) => r.kind)).toEqual([
      'liquidation',
      'trigger',
      'level',
      'level',
      'level',
      'spot',
    ]);
    expect(rows.map((r) => r.price)).toEqual([...rows.map((r) => r.price)].sort((a, b) => b - a));
    const trigger = rows.find((r) => r.kind === 'trigger')?.chance;
    expect(trigger).toBe(touchProbability(200, 218.22, 0.6, 86_400, 'up'));
    for (const row of rows.filter((r) => r.kind === 'level'))
      expect(row.chance).toBeGreaterThan(trigger ?? 0);
  });

  it('never throws on a degenerate trigger', () => {
    expect(ladderLevels(200, 200, 180, 'down', 0.6, 86_400)).toEqual([
      { kind: 'spot', price: 200, chance: undefined },
      { kind: 'trigger', price: 200, chance: 1 },
      { kind: 'liquidation', price: 180, chance: undefined },
    ]);
  });
});

describe('premiumForChance', () => {
  it('charges the policy floor when the chance is zero', () => {
    expect(premiumForChance(0)).toBe(200_000n);
  });

  it('is the makers’ default ask on 100 USDC', () => {
    const chance = 0.004;
    expect(premiumForChance(chance)).toBe(premiumFor(100_000_000n, askFor(chance, DEFAULT_POLICY)));
  });
});

describe('confidencePercent', () => {
  it('reads the same ratio the program checks, as a percentage', () => {
    expect(confidencePercent(2_000_000n, 11_976_000_000n)).toBe(0.0167);
    expect(formatConfidencePercent(confidencePercent(2_000_000n, 11_976_000_000n))).toBe('0.0167%');
    expect(formatConfidencePercent(confidencePercent(500_000n, 100_000_000n))).toBe('0.50%');
  });

  it('handles zero confidence and refuses a zero price', () => {
    expect(formatConfidencePercent(confidencePercent(0n, 100n))).toBe('0.00%');
    expect(confidencePercent(1n, 0n)).toBeUndefined();
    expect(formatConfidencePercent(undefined)).toBe('—');
  });
});

describe('vaultRelation', () => {
  it('reads exact, surplus and short samples without losing the sign', () => {
    expect(vaultRelation(100n, 100n)).toBe('=');
    expect(vaultRelation(101n, 100n)).toBe('≥');
    expect(vaultRelation(99n, 100n)).toBe('<');
  });
});

describe('pricingPoint', () => {
  it('prices a 10x long for 24 hours from the exact rounded trigger', () => {
    const point = pricingPoint(200, 10, 86_400, 0.6);
    const chance = touchProbability(200, 181.59, 0.6, 86_400, 'down');
    expect(point.chance).toBe(chance);
    expect(point.premium).toBe(premiumFor(100_000_000n, askFor(chance, DEFAULT_POLICY)));
  });

  it('stays finite and funded at both ends of the leverage range', () => {
    for (const leverage of [3, 20]) {
      for (const seconds of [3_600, 604_800]) {
        const point = pricingPoint(200, leverage, seconds, 0.6);
        expect(point.chance).toBeGreaterThanOrEqual(0);
        expect(point.chance).toBeLessThanOrEqual(1);
        expect(point.premium).toBeGreaterThan(0n);
        expect(point.premium).toBeLessThan(100_000_000n);
      }
    }
  });

  it('costs more as leverage and time add ways to touch', () => {
    for (const seconds of [3_600, 604_800]) {
      expect(pricingPoint(200, 20, seconds, 0.6).premium).toBeGreaterThan(
        pricingPoint(200, 3, seconds, 0.6).premium,
      );
    }
    for (const leverage of [3, 10, 20]) {
      expect(pricingPoint(200, leverage, 604_800, 0.6).premium).toBeGreaterThan(
        pricingPoint(200, leverage, 3_600, 0.6).premium,
      );
    }
  });
});
