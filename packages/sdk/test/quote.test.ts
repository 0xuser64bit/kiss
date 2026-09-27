import { Keypair } from '@solana/web3.js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  decodeQuote,
  encodeQuote,
  fromHex,
  normalizeFeedId,
  type Quote,
  QuoteError,
  toHex,
} from '../src/index.ts';
import { BUYER, GOLDEN_MESSAGE, GOLDEN_QUOTE, MAKER } from './helpers.ts';

describe('quote codec (PROTOCOL.md §6)', () => {
  it('encodes the golden quote byte for byte', () => {
    expect(toHex(encodeQuote(GOLDEN_QUOTE))).toBe(toHex(GOLDEN_MESSAGE));
  });

  it('decodes the golden message to the §6.4 fields', () => {
    const q = decodeQuote(GOLDEN_MESSAGE);
    expect(q.maker.toBase58()).toBe('AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9');
    expect(q.buyer.toBase58()).toBe('9hSR6S7WPtxmTojgo6GG3k4yDPecgJY292j7xrsUGWBu');
    expect(q.programId.toBase58()).toBe('29d2S7vB453rNYFdR5Ycwt7y9haRT5fwVwL9zTmBhfV2');
    expect(q).toEqual(GOLDEN_QUOTE);
  });

  it('puts each field at its spec offset', () => {
    const bytes = encodeQuote(GOLDEN_QUOTE);
    expect(toHex(bytes.subarray(80, 112))).toBe(toHex(MAKER.publicKey.toBytes()));
    expect(toHex(bytes.subarray(112, 144))).toBe(toHex(BUYER.publicKey.toBytes()));
    expect(bytes[176]).toBe(0);
    expect(toHex(bytes.subarray(177, 185))).toBe('0004f54304000000');
    expect(toHex(bytes.subarray(221, 229))).toBe('2a00000000000000');
  });

  it('rejects wrong lengths, domains and direction bytes', () => {
    expect(() => decodeQuote(GOLDEN_MESSAGE.subarray(0, 228))).toThrow(QuoteError);
    expect(() => decodeQuote(new Uint8Array([...GOLDEN_MESSAGE, 0]))).toThrow(QuoteError);
    const domain = GOLDEN_MESSAGE.slice();
    domain[15] = 0x32;
    expect(() => decodeQuote(domain)).toThrow(/domain/);
    const direction = GOLDEN_MESSAGE.slice();
    direction[176] = 2;
    expect(() => decodeQuote(direction)).toThrow(/direction/);
  });

  it('refuses to encode out-of-range integers instead of wrapping them', () => {
    expect(() => encodeQuote({ ...GOLDEN_QUOTE, payout: -1n })).toThrow(RangeError);
    expect(() => encodeQuote({ ...GOLDEN_QUOTE, payout: 1n << 64n })).toThrow(RangeError);
    expect(() => encodeQuote({ ...GOLDEN_QUOTE, barrier: 1n << 63n })).toThrow(RangeError);
    expect(() => encodeQuote({ ...GOLDEN_QUOTE, expo: 2 ** 31 })).toThrow(RangeError);
    expect(() => encodeQuote({ ...GOLDEN_QUOTE, feedId: '0x1234' })).toThrow(RangeError);
  });

  it('round-trips any quote', () => {
    const key = fc
      .uint8Array({ minLength: 32, maxLength: 32 })
      .map((b) => Keypair.fromSeed(b).publicKey);
    const u64 = fc.bigInt({ min: 0n, max: (1n << 64n) - 1n });
    const i64 = fc.bigInt({ min: -(1n << 63n), max: (1n << 63n) - 1n });
    const time = fc.integer({ min: 0, max: 2 ** 40 });
    fc.assert(
      fc.property(
        fc.record({
          programId: key,
          usdcMint: key,
          maker: key,
          buyer: key,
          feedId: fc.uint8Array({ minLength: 32, maxLength: 32 }).map((b) => `0x${toHex(b)}`),
          direction: fc.constantFrom('down' as const, 'up' as const),
          barrier: i64,
          expo: fc.integer({ min: -(2 ** 31), max: 2 ** 31 - 1 }),
          windowEnd: time,
          payout: u64,
          premium: u64,
          validUntil: time,
          nonce: u64,
        }),
        (q: Quote) => {
          expect(decodeQuote(encodeQuote(q))).toEqual(q);
        },
      ),
    );
  });

  it('normalizes feed ids', () => {
    expect(
      normalizeFeedId('EF0D8B6FDA2CEBA41DA15D4095D1DA392A0D2F8ED0C6C7BC0F4CFAC8C280B56D'),
    ).toBe(GOLDEN_QUOTE.feedId);
    expect(() => normalizeFeedId('0xef0d')).toThrow(RangeError);
    expect(fromHex(GOLDEN_QUOTE.feedId)).toHaveLength(32);
  });
});
