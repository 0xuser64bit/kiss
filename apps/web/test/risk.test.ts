import { describe, expect, it } from 'vitest';
import { coverQuery, riskRows, riskShareText } from '../src/lib/risk.ts';

const at = <T>(xs: readonly T[], i: number): T => {
  const value = xs[i];
  if (value === undefined) throw new Error(`missing fixture row ${i}`);
  return value;
};

const positions = [
  {
    address: 'a',
    venue: 'jupiter' as const,
    market: 'SOL' as const,
    side: 'long' as const,
    liquidation: '182000000',
  },
  {
    address: 'b',
    venue: 'jupiter' as const,
    market: 'BTC' as const,
    side: 'short' as const,
    liquidation: '218000000',
  },
  {
    address: 'c',
    venue: 'phoenix' as const,
    market: 'ETH' as const,
    side: 'long' as const,
    liquidation: null,
  },
];

const prices = { SOL: 200, ETH: 3_000, BTC: 200 };

describe('riskRows', () => {
  it('sets the trigger just before a long liquidation', () => {
    const rows = riskRows(positions, prices, 0.6);
    expect(at(rows, 0).trigger).toBeCloseTo(182.91, 2);
    expect(at(rows, 0).direction).toBe('down');
    expect(at(rows, 0).distancePct).toBeCloseTo(0.09, 4);
  });

  it('sets the trigger just before a short liquidation', () => {
    const rows = riskRows(positions, prices, 0.6);
    expect(at(rows, 1).trigger).toBeCloseTo(216.91, 2);
    expect(at(rows, 1).direction).toBe('up');
  });

  it('skips positions with no liquidation price', () => {
    expect(riskRows(positions, prices, 0.6)).toHaveLength(2);
  });

  it('gives a 24-hour chance and a longer-window chance', () => {
    const row = at(riskRows(positions, prices, 0.6), 0);
    expect(row.chances['24 h']).toBeGreaterThan(0);
    expect(row.chances['7 d']).toBeGreaterThan(row.chances['24 h']);
  });

  it('calls out the position closest to liquidation', () => {
    const rows = riskRows(positions, prices, 0.6);
    expect(at(riskRows([at(positions, 1), at(positions, 0)], prices, 0.6), 0).closest).toBe(true);
    expect(rows.some((r) => r.closest)).toBe(true);
  });

  it('flags a position already past its liquidation price', () => {
    const row = at(riskRows([at(positions, 0)], { SOL: 170, ETH: 3_000, BTC: 200 }, 0.6), 0);
    expect(row.crossed).toBe(true);
    expect(row.distancePct).toBe(0);
  });

  it('does not invent a row without a live price', () => {
    expect(riskRows(positions, { ...prices, SOL: 0 }, 0.6)).toHaveLength(1);
  });

  it('uses each market’s own sigma when one is supplied', () => {
    const calm = riskRows(positions, prices, { SOL: 0.2, ETH: 0.2, BTC: 0.2 });
    const wild = riskRows(positions, prices, { SOL: 1.2, ETH: 1.2, BTC: 1.2 });
    expect(at(wild, 0).chances['24 h']).toBeGreaterThan(at(calm, 0).chances['24 h']);
    expect(at(wild, 1).chances['24 h']).toBeGreaterThan(at(calm, 1).chances['24 h']);
  });
});

describe('coverQuery and riskShareText', () => {
  it('builds a link the ticket can open', () => {
    const row = at(riskRows(positions, prices, 0.6), 0);
    const query = coverQuery(row, '100');
    expect(query).toContain('market=SOL');
    expect(query).toContain('side=down');
    expect(query).toContain('window=24h');
    expect(query).toContain('trigger=');
  });

  it('writes a shareable sentence without inventing a forecast', () => {
    const row = at(riskRows(positions, prices, 0.6), 0);
    const text = riskShareText('abc123', row);
    expect(text).toContain('SOL long');
    expect(text).toContain('9.0% from liquidation');
    expect(text).toContain('model');
  });
});
