import { describe, expect, it } from 'vitest';
import { choseTerms, parseTerms } from '../src/lib/terms.ts';

describe('parseTerms', () => {
  it('reads a landing-page link', () => {
    expect(
      parseTerms({ market: 'SOL', side: 'down', trigger: '107.40', window: '24h', payout: '100' }),
    ).toEqual({
      market: 'SOL',
      direction: 'down',
      trigger: '107.40',
      windowKey: '24 h',
      payout: '100',
    });
  });

  it('accepts a spaced window and a lower-case market', () => {
    expect(parseTerms({ market: 'btc', window: '7 d' })).toEqual({
      market: 'BTC',
      windowKey: '7 d',
    });
    expect(parseTerms({ market: 'eth' })).toEqual({ market: 'ETH' });
  });

  it('drops anything malformed', () => {
    expect(
      parseTerms({
        market: 'DOGE',
        side: 'sideways',
        trigger: '1e3',
        window: '2h',
        payout: '-5',
      }),
    ).toEqual({});
    expect(parseTerms({ trigger: '0', payout: '1.1234567' })).toEqual({});
    expect(parseTerms({ trigger: '123.456' })).toEqual({});
  });

  it('reads the ten-minute window', () => {
    expect(parseTerms({ window: '10m' })).toEqual({ windowKey: '10 m' });
  });

  it('takes the first of repeated parameters', () => {
    expect(parseTerms({ market: ['BTC', 'SOL'] })).toEqual({ market: 'BTC' });
  });
});

describe('choseTerms', () => {
  it('is true for any ticket term, even without a trigger', () => {
    expect(choseTerms({ market: 'BTC', direction: 'up', windowKey: '24 h' })).toBe(true);
    expect(choseTerms({ payout: '100' })).toBe(true);
    expect(choseTerms({ trigger: '100.00' })).toBe(true);
  });

  it('is false for an empty link or one that only names a wallet', () => {
    expect(choseTerms({})).toBe(false);
    expect(choseTerms({ wallet: 'So11111111111111111111111111111111111111112' })).toBe(false);
  });
});
