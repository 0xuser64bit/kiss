import { describe, expect, it } from 'vitest';
import type { PriceBody } from '../src/lib/api-types.ts';
import { blinkCover } from '../src/server/blink.ts';

const spot = (market: 'SOL' | 'ETH' | 'BTC', price: string): PriceBody => ({
  source: 'hermes',
  prices: {
    [`${market}/USD`]: {
      feedId: `0x${'00'.repeat(32)}`,
      price,
      conf: '1000',
      expo: -8,
      publishTime: 1_791_036_095,
    },
  },
});

describe('blinkCover', () => {
  it('derives a trigger 5% from spot on the side the link names', () => {
    const down = blinkCover(
      new URLSearchParams({ market: 'SOL', side: 'down' }),
      spot('SOL', '20000000000'),
    );
    expect(down).toMatchObject({ market: 'SOL', direction: 'down', trigger: '190.00' });
    if (!('error' in down)) expect(down.query.get('trigger')).toBe('190.00');

    const up = blinkCover(
      new URLSearchParams({ market: 'SOL', side: 'up' }),
      spot('SOL', '20000000000'),
    );
    expect(up).toMatchObject({ direction: 'up', trigger: '210.00' });
  });

  it('honours a link trigger that has not been crossed', () => {
    const r = blinkCover(
      new URLSearchParams({ market: 'SOL', side: 'down', trigger: '150.00' }),
      spot('SOL', '20000000000'),
    );
    expect(r).toMatchObject({ trigger: '150.00' });
  });

  it('refuses a trigger the price already crossed, naming the side needed', () => {
    const crossed = blinkCover(
      new URLSearchParams({ market: 'SOL', side: 'down', trigger: '250.00' }),
      spot('SOL', '20000000000'),
    );
    expect(crossed).toEqual({ error: expect.stringContaining('below spot is needed') });
  });

  it('reports a market with no live price instead of guessing one', () => {
    const r = blinkCover(new URLSearchParams({ market: 'BTC' }), spot('SOL', '20000000000'));
    expect(r).toEqual({ error: expect.stringContaining('No live BTC/USD price') });
  });

  it('carries the payout through when the link names one, and omits it otherwise', () => {
    const withPayout = blinkCover(
      new URLSearchParams({ market: 'SOL', payout: '25' }),
      spot('SOL', '20000000000'),
    );
    if (!('error' in withPayout)) expect(withPayout.payout).toBe('25');
    const none = blinkCover(new URLSearchParams({ market: 'SOL' }), spot('SOL', '20000000000'));
    if (!('error' in none)) expect(none.payout).toBeUndefined();
  });
});
