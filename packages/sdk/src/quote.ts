import { PublicKey } from '@solana/web3.js';
import { ByteReader, ByteWriter, bytesEqual, fromBase64, fromHex, toHex } from './bytes.ts';
import {
  MAX_WINDOW_SECS,
  MIN_PAYOUT,
  MIN_WINDOW_SECS,
  QUOTE_DOMAIN,
  QUOTE_LEN,
} from './constants.ts';
import { verifyEd25519 } from './ed25519.ts';

export type Direction = 'down' | 'up';

/** The 229-byte signed quote (PROTOCOL.md §6.1). Amounts and prices are bigint; times, unix seconds. */
export interface Quote {
  programId: PublicKey;
  usdcMint: PublicKey;
  maker: PublicKey;
  buyer: PublicKey;
  /** `0x` + 64 lowercase hex. */
  feedId: string;
  direction: Direction;
  /** In the feed's fixed point: `barrier × 10^expo` dollars. */
  barrier: bigint;
  expo: number;
  windowEnd: number;
  payout: bigint;
  premium: bigint;
  /** The last second the quote can be filled. */
  validUntil: number;
  nonce: bigint;
}

export function normalizeFeedId(feedId: string): string {
  const bytes = fromHex(feedId);
  if (bytes.length !== 32) throw new RangeError(`feed id must be 32 bytes: ${feedId}`);
  return `0x${toHex(bytes)}`;
}

export function encodeQuote(q: Quote): Uint8Array {
  return new ByteWriter(QUOTE_LEN)
    .raw(QUOTE_DOMAIN, 16)
    .raw(q.programId.toBytes(), 32)
    .raw(q.usdcMint.toBytes(), 32)
    .raw(q.maker.toBytes(), 32)
    .raw(q.buyer.toBytes(), 32)
    .raw(fromHex(q.feedId), 32)
    .u8(q.direction === 'down' ? 0 : 1)
    .i64(q.barrier)
    .i32(q.expo)
    .i64(BigInt(q.windowEnd))
    .u64(q.payout)
    .u64(q.premium)
    .i64(BigInt(q.validUntil))
    .u64(q.nonce)
    .done();
}

export class QuoteError extends Error {
  override name = 'QuoteError';
}

/** Decodes exactly 229 bytes with the Kiss domain; throws `QuoteError` otherwise. */
export function decodeQuote(bytes: Uint8Array): Quote {
  if (bytes.length !== QUOTE_LEN) throw new QuoteError(`quote is ${bytes.length} bytes, not 229`);
  const r = new ByteReader(bytes);
  if (!bytesEqual(r.raw(16), QUOTE_DOMAIN)) throw new QuoteError('wrong quote domain');
  const programId = new PublicKey(r.raw(32));
  const usdcMint = new PublicKey(r.raw(32));
  const maker = new PublicKey(r.raw(32));
  const buyer = new PublicKey(r.raw(32));
  const feedId = `0x${toHex(r.raw(32))}`;
  const directionByte = r.u8();
  if (directionByte > 1) throw new QuoteError(`direction byte ${directionByte}`);
  try {
    return {
      programId,
      usdcMint,
      maker,
      buyer,
      feedId,
      direction: directionByte === 0 ? 'down' : 'up',
      barrier: r.i64(),
      expo: r.i32(),
      windowEnd: r.i64AsNumber(),
      payout: r.u64(),
      premium: r.u64(),
      validUntil: r.i64AsNumber(),
      nonce: r.u64(),
    };
  } catch (e) {
    throw new QuoteError(`malformed quote: ${(e as Error).message}`);
  }
}

/** POST /quote request body (PROTOCOL.md §8). Amounts and prices travel as decimal strings. */
export interface QuoteRequest {
  buyer: string;
  feedId: string;
  direction: Direction;
  barrier: string;
  expo: number;
  windowEnd: number;
  payout: string;
}

export interface QuoteModel {
  spot: string;
  sigma: number;
  tSeconds: number;
  fair: number;
  ask: number;
}

/** POST /quote 200 response. Only `message` and `signature` are trusted, after decoding. */
export interface QuoteResponse {
  message: string;
  signature: string;
  maker: string;
  premium: string;
  validUntil: number;
  model?: QuoteModel;
}

export type VerifiedQuote =
  | { ok: true; quote: Quote; message: Uint8Array; signature: Uint8Array }
  | { ok: false; reason: string };

/**
 * Everything a client must check before showing or filling a quote: the signed bytes decode, the
 * signature verifies under the quote's maker, the maker is the one that answered, the deployment
 * matches, every term matches the request, the premium is sane and the quote is still valid.
 * The JSON `premium` and `model` are never used.
 */
export async function verifyQuote(
  response: QuoteResponse,
  request: QuoteRequest,
  deployment: { programId: PublicKey; usdcMint: PublicKey },
  nowSeconds: number,
): Promise<VerifiedQuote> {
  let message: Uint8Array;
  let signature: Uint8Array;
  let quote: Quote;
  try {
    message = fromBase64(response.message);
    signature = fromBase64(response.signature);
    quote = decodeQuote(message);
  } catch (e) {
    return { ok: false, reason: `undecodable quote: ${(e as Error).message}` };
  }
  if (signature.length !== 64) return { ok: false, reason: 'signature is not 64 bytes' };
  if (!(await verifyEd25519(quote.maker.toBytes(), message, signature))) {
    return { ok: false, reason: 'signature does not verify' };
  }
  const mismatches: string[] = [];
  const check = (name: string, same: boolean) => {
    if (!same) mismatches.push(name);
  };
  check('maker', quote.maker.toBase58() === response.maker);
  check('program', quote.programId.equals(deployment.programId));
  check('mint', quote.usdcMint.equals(deployment.usdcMint));
  check('buyer', quote.buyer.toBase58() === request.buyer);
  check('feed', quote.feedId === normalizeFeedId(request.feedId));
  check('direction', quote.direction === request.direction);
  check('barrier', quote.barrier.toString() === request.barrier);
  check('expo', quote.expo === request.expo);
  check('window end', quote.windowEnd === request.windowEnd);
  check('payout', quote.payout.toString() === request.payout);
  if (mismatches.length > 0) {
    return { ok: false, reason: `quote differs from the request: ${mismatches.join(', ')}` };
  }
  if (!(quote.premium > 0n && quote.premium < quote.payout)) {
    return { ok: false, reason: 'premium out of range' };
  }
  if (quote.barrier <= 0n) return { ok: false, reason: 'barrier out of range' };
  if (quote.payout < MIN_PAYOUT) return { ok: false, reason: 'payout out of range' };
  // The program enforces windowEnd − (now + delay) ≥ 60 and windowEnd − now ≤ 30 days.
  // The client doesn't know the delay (0–60 s), so require the window to clear 60 s from now.
  if (quote.windowEnd - nowSeconds < MIN_WINDOW_SECS) {
    return { ok: false, reason: 'window too short' };
  }
  if (quote.windowEnd - nowSeconds > MAX_WINDOW_SECS) {
    return { ok: false, reason: 'window too long' };
  }
  if (quote.validUntil < nowSeconds) return { ok: false, reason: 'quote expired' };
  return { ok: true, quote, message, signature };
}
