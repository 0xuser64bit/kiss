import { Keypair, PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  encodeQuote,
  KISS_PROGRAM_ID,
  type QuoteRequest,
  type QuoteResponse,
  toBase64,
  verifyQuote,
} from '../src/index.ts';
import { ed25519Signer } from '../src/node.ts';
import { BUYER, GOLDEN_QUOTE, MAKER } from './helpers.ts';

const deployment = { programId: KISS_PROGRAM_ID, usdcMint: GOLDEN_QUOTE.usdcMint };
const quote = { ...GOLDEN_QUOTE, programId: KISS_PROGRAM_ID };
const request: QuoteRequest = {
  buyer: BUYER.publicKey.toBase58(),
  feedId: quote.feedId,
  direction: 'down',
  barrier: '18320000000',
  expo: -8,
  windowEnd: quote.windowEnd,
  payout: '100000000',
};

function respond(q = quote, signer = MAKER): QuoteResponse {
  const message = encodeQuote(q);
  return {
    message: toBase64(message),
    signature: toBase64(ed25519Signer(signer).sign(message)),
    maker: q.maker.toBase58(),
    premium: '1', // never trusted
    validUntil: q.validUntil,
  };
}

describe('verifyQuote: decode the signed message, never trust the JSON', () => {
  const now = quote.validUntil - 5;

  it('accepts a matching, correctly signed quote and reads the premium from the message', async () => {
    const result = await verifyQuote(respond(), request, deployment, now);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.quote.premium).toBe(522_238n);
  });

  it('rejects a signature by anyone but the quote’s maker', async () => {
    const result = await verifyQuote(respond(quote, Keypair.generate()), request, deployment, now);
    expect(result).toEqual({ ok: false, reason: 'signature does not verify' });
  });

  it('rejects a maker field that differs from the signer', async () => {
    const response = { ...respond(), maker: Keypair.generate().publicKey.toBase58() };
    const result = await verifyQuote(response, request, deployment, now);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/maker/);
  });

  it('rejects every term that differs from the request', async () => {
    const cases: Array<[Partial<typeof quote>, RegExp]> = [
      [{ buyer: Keypair.generate().publicKey }, /buyer/],
      [{ direction: 'up' }, /direction/],
      [{ barrier: 18_320_000_001n }, /barrier/],
      [{ expo: -7 }, /expo/],
      [{ windowEnd: quote.windowEnd + 1 }, /window end/],
      [{ payout: 100_000_001n }, /payout/],
      [{ feedId: `0x${'00'.repeat(32)}` }, /feed/],
      [{ programId: new PublicKey(new Uint8Array(32).fill(0x11)) }, /program/],
      [{ usdcMint: Keypair.generate().publicKey }, /mint/],
    ];
    for (const [change, reason] of cases) {
      const result = await verifyQuote(respond({ ...quote, ...change }), request, deployment, now);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toMatch(reason);
    }
  });

  it('rejects a premium of zero or of the whole payout, and an expired quote', async () => {
    for (const premium of [0n, quote.payout]) {
      const result = await verifyQuote(respond({ ...quote, premium }), request, deployment, now);
      expect(result).toEqual({ ok: false, reason: 'premium out of range' });
    }
    const late = await verifyQuote(respond(), request, deployment, quote.validUntil + 1);
    expect(late).toEqual({ ok: false, reason: 'quote expired' });
  });

  it('rejects a barrier, payout or window the program would refuse', async () => {
    const barrier = await verifyQuote(
      respond({ ...quote, barrier: 0n }),
      { ...request, barrier: '0' },
      deployment,
      now,
    );
    expect(barrier).toEqual({ ok: false, reason: 'barrier out of range' });
    const payout = await verifyQuote(
      respond({ ...quote, payout: 999_999n, premium: 1n }),
      { ...request, payout: '999999' },
      deployment,
      now,
    );
    expect(payout).toEqual({ ok: false, reason: 'payout out of range' });
    const short = await verifyQuote(
      respond({ ...quote, windowEnd: now + 59 }),
      { ...request, windowEnd: now + 59 },
      deployment,
      now,
    );
    expect(short).toEqual({ ok: false, reason: 'window too short' });
    const long = await verifyQuote(
      respond({ ...quote, windowEnd: now + 2_592_001 }),
      { ...request, windowEnd: now + 2_592_001 },
      deployment,
      now,
    );
    expect(long).toEqual({ ok: false, reason: 'window too long' });
  });

  it('rejects garbage', async () => {
    const result = await verifyQuote({ ...respond(), message: 'AAAA' }, request, deployment, now);
    expect(result.ok).toBe(false);
  });
});
