import { describe, expect, it } from 'vitest';
import { isHyperliquidAddress, parseHyperliquidState } from '../src/lib/hyperliquid.ts';

const at = <T>(xs: readonly T[], i: number): T => {
  const value = xs[i];
  if (value === undefined) throw new Error(`missing position ${i}`);
  return value;
};

const state = {
  assetPositions: [
    {
      position: {
        coin: 'ETH',
        entryPx: '2986.3',
        liquidationPx: '2866.26936529',
        leverage: { value: 20, type: 'isolated', rawUsd: '-95.059824' },
        marginUsed: '4.967826',
        positionValue: '100.02765',
        szi: '0.0335',
        unrealizedPnl: '-0.0134',
      },
      type: 'oneWay',
    },
    {
      position: {
        coin: 'BTC',
        entryPx: '60000',
        liquidationPx: '62000',
        leverage: { value: 5, type: 'cross' },
        marginUsed: '20',
        positionValue: '100',
        szi: '-0.00166666',
      },
      type: 'oneWay',
    },
    {
      position: {
        coin: 'SOL',
        entryPx: '100',
        liquidationPx: null,
        leverage: { value: 3, type: 'cross' },
        marginUsed: '10',
        positionValue: '30',
        szi: '0.3',
      },
      type: 'oneWay',
    },
  ],
  marginSummary: { accountValue: '13109.482328' },
};

describe('isHyperliquidAddress', () => {
  it('accepts a 20-byte hex address', () => {
    expect(isHyperliquidAddress('0x0000000000000000000000000000000000000000')).toBe(true);
  });

  it('rejects a Solana address and malformed hex', () => {
    expect(isHyperliquidAddress('35FrLx7awnTSZZHxxAJJuSo41qdSbH25y49iXiaC7B4K')).toBe(false);
    expect(isHyperliquidAddress('0x123')).toBe(false);
  });
});

describe('parseHyperliquidState', () => {
  it('reads a long with the venue’s own liquidation price', () => {
    const rows = parseHyperliquidState('0xabc', state);
    expect(rows).toHaveLength(2);
    expect(at(rows, 0)).toMatchObject({ market: 'ETH', side: 'long', leverage: 20 });
    expect(at(rows, 0).entry).toBe('2986300000');
    expect(at(rows, 0).liquidation).toBe('2866269365');
  });

  it('reads a short from the sign of the position size', () => {
    const rows = parseHyperliquidState('0xabc', state);
    expect(at(rows, 1)).toMatchObject({ market: 'BTC', side: 'short', leverage: 5 });
    expect(at(rows, 1).liquidation).toBe('62000000000');
  });

  it('skips a position with no liquidation price', () => {
    expect(parseHyperliquidState('0xabc', state).some((p) => p.market === 'SOL')).toBe(false);
  });

  it('ignores markets Kiss does not cover', () => {
    const unknown = {
      assetPositions: [
        {
          position: {
            coin: 'xyz:TSLA',
            entryPx: '100',
            liquidationPx: '90',
            leverage: { value: 3, type: 'cross' },
            marginUsed: '10',
            positionValue: '30',
            szi: '0.3',
          },
          type: 'oneWay',
        },
      ],
    };
    expect(parseHyperliquidState('0xabc', unknown)).toHaveLength(0);
  });
});
