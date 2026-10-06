import { FEEDS } from '@kiss/sdk';
import { describe, expect, it } from 'vitest';
import { marketOf } from '../src/lib/data.ts';

describe('marketOf', () => {
  it('maps each covered feed to its market', () => {
    expect(marketOf(FEEDS['SOL/USD'])).toBe('SOL');
    expect(marketOf(FEEDS['ETH/USD'])).toBe('ETH');
    expect(marketOf(FEEDS['BTC/USD'])).toBe('BTC');
  });

  it('returns undefined for an unknown feed instead of guessing SOL', () => {
    expect(marketOf(`0x${'00'.repeat(32)}`)).toBeUndefined();
  });
});
