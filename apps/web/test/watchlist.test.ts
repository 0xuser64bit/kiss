import { describe, expect, it } from 'vitest';
import { addWatch, parseWatchlist, removeWatch, serializeWatchlist } from '../src/lib/watchlist.ts';

const at = <T>(xs: readonly T[], i: number): T => {
  const value = xs[i];
  if (value === undefined) throw new Error(`missing entry ${i}`);
  return value;
};

const wallet = '35FrLx7awnTSZZHxxAJJuSo41qdSbH25y49iXiaC7B4K';
const other = 'EZDp4cACxa6tzwgoyQ1F4Gi6yzkZdXoWsH543sAA553N';

describe('parseWatchlist', () => {
  it('accepts the saved shape', () => {
    expect(parseWatchlist(JSON.stringify([{ wallet, hl: '' }]))).toEqual([{ wallet, hl: '' }]);
  });

  it('returns empty for missing, malformed or unsafe data', () => {
    expect(parseWatchlist(undefined)).toEqual([]);
    expect(parseWatchlist('not json')).toEqual([]);
    expect(parseWatchlist(JSON.stringify([{ wallet: 'nope' }]))).toEqual([]);
    expect(parseWatchlist(JSON.stringify({ wallet }))).toEqual([]);
  });

  it('bounds the list and drops duplicates', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      wallet: i % 2 === 0 ? wallet : other,
      hl: '',
    }));
    const parsed = parseWatchlist(JSON.stringify(many));
    expect(parsed).toHaveLength(2);
  });
});

describe('addWatch and removeWatch', () => {
  it('adds a wallet once and removes it by address', () => {
    const one = addWatch([], wallet);
    expect(addWatch(one, wallet)).toEqual(one);
    expect(removeWatch(one, wallet)).toEqual([]);
  });

  it('keeps a Hyperliquid address with the wallet', () => {
    const hl = '0x0000000000000000000000000000000000000000';
    const list = addWatch([], wallet, hl);
    expect(at(list, 0).hl).toBe(hl);
  });

  it('round-trips through storage', () => {
    const list = addWatch([], wallet);
    expect(parseWatchlist(serializeWatchlist(list))).toEqual(list);
  });
});
