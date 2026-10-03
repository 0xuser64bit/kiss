import { Ed25519Program, Keypair } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { coverFromTransactions, coverPda, encodeQuote, KISS_PROGRAM_ID } from '../src/index.ts';
import { ed25519Signer } from '../src/node.ts';
import { GOLDEN_QUOTE, MAKER } from './helpers.ts';

// A closed cover's transactions, with the log lines the program writes (PROTOCOL.md §4.5–4.8).
const quote = { ...GOLDEN_QUOTE, programId: KISS_PROGRAM_ID };
const message = encodeQuote(quote);
const ed25519 = Ed25519Program.createInstructionWithPublicKey({
  publicKey: MAKER.publicKey.toBytes(),
  message,
  signature: ed25519Signer(MAKER).sign(message),
}).data;
const address = coverPda(KISS_PROGRAM_ID, quote.maker, quote.nonce);
const start = quote.windowEnd - 86_397;
const fill = {
  signature: 'fill-sig',
  logs: [
    'Program ComputeBudget111111111111111111111111111111 invoke [1]',
    `Program log: fill cover=${address.toBase58()} maker=${quote.maker.toBase58()} buyer=${quote.buyer.toBase58()} payout=${quote.payout} premium=${quote.premium} window=${start}..${quote.windowEnd}`,
  ],
  // Another signature check first: only the one holding a Kiss quote counts.
  ed25519: [new Uint8Array(16), Uint8Array.from(ed25519)],
};
const trip = {
  signature: 'prove-sig',
  logs: [
    `Program log: tripped cover=${address.toBase58()} price=18310000000 conf=900000 expo=-8 publish_time=${start + 600}`,
  ],
  ed25519: [],
};
const close = {
  signature: 'close-sig',
  logs: [`Program log: closed cover=${address.toBase58()}`],
  ed25519: [],
};

describe('a closed cover, rebuilt from its transactions (ADR 0017)', () => {
  it('takes the terms from the signed quote and the outcome from the logs', () => {
    const history = coverFromTransactions(address, [close, trip, fill]);
    expect(history).not.toBeNull();
    if (!history) return;
    expect(history).toMatchObject({ fill: 'fill-sig', proof: 'prove-sig', close: 'close-sig' });
    const c = history.cover;
    expect(c.maker.equals(quote.maker) && c.buyer.equals(quote.buyer)).toBe(true);
    expect([c.feedId, c.direction, c.barrier, c.expo]).toEqual([
      quote.feedId,
      'down',
      18_320_000_000n,
      -8,
    ]);
    expect([c.windowStart, c.windowEnd, c.payout, c.premium, c.nonce]).toEqual([
      start,
      quote.windowEnd,
      100_000_000n,
      522_238n,
      42n,
    ]);
    expect([c.status, c.tripPrice, c.tripConf, c.tripPublishTime]).toEqual([
      'tripped',
      18_310_000_000n,
      900_000n,
      start + 600,
    ]);
    // Not in any transaction: zero, never guessed.
    expect([c.graceSecs, c.maxConfBps]).toEqual([0, 0]);
  });

  it('reads an expiry, and refuses another cover’s logs or a fill without its quote', () => {
    const expired = {
      signature: 'settle-sig',
      logs: [`Program log: expired cover=${address.toBase58()}`],
      ed25519: [],
    };
    expect(coverFromTransactions(address, [fill, expired])?.cover.status).toBe('expired');
    const other = Keypair.generate().publicKey;
    expect(coverFromTransactions(other, [fill, trip])).toBeNull();
    expect(coverFromTransactions(address, [{ ...fill, ed25519: [] }])).toBeNull();
    // A quote whose window disagrees with the fill's log is not this cover's quote.
    const wrong = fill.logs[1]?.replace(`..${quote.windowEnd}`, `..${quote.windowEnd + 1}`) ?? '';
    expect(coverFromTransactions(address, [{ ...fill, logs: [wrong] }])).toBeNull();
  });
});
