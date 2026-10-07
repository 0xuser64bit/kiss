import { Ed25519Program, Keypair, type TransactionInstruction } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  coverFromTransactions,
  coverPda,
  encodeQuote,
  fillQuoteIx,
  KISS_PROGRAM_ID,
  programLogs,
} from '../src/index.ts';
import { ed25519Signer } from '../src/node.ts';
import { GOLDEN_QUOTE, MAKER } from './helpers.ts';

// A closed cover's transactions, with the log lines the program writes (PROTOCOL.md §4.5–4.8).
const quote = { ...GOLDEN_QUOTE, programId: KISS_PROGRAM_ID };
const message = encodeQuote(quote);
const ed25519 = Ed25519Program.createInstructionWithPublicKey({
  publicKey: MAKER.publicKey.toBytes(),
  message,
  signature: ed25519Signer(MAKER).sign(message),
});
const address = coverPda(KISS_PROGRAM_ID, quote.maker, quote.nonce);
const instruction = (ix: TransactionInstruction) => ({
  programId: ix.programId,
  accounts: ix.keys.map((k) => k.pubkey),
  data: ix.data,
});
const fillInstruction = instruction(
  fillQuoteIx(
    { programId: KISS_PROGRAM_ID, usdcMint: quote.usdcMint },
    quote.buyer,
    Keypair.generate().publicKey,
    quote.maker,
    quote.nonce,
  ),
);
const start = quote.windowEnd - 86_397;
const logsFrom = (program: string, lines: string[]) => [
  `Program ${program} invoke [1]`,
  ...lines,
  `Program ${program} success`,
];
const fill = {
  signature: 'fill-sig',
  logs: logsFrom(KISS_PROGRAM_ID.toBase58(), [
    `Program log: fill cover=${address.toBase58()} maker=${quote.maker.toBase58()} buyer=${quote.buyer.toBase58()} payout=${quote.payout} premium=${quote.premium} window=${start}..${quote.windowEnd}`,
  ]),
  instructions: [instruction(ed25519), fillInstruction],
};
const trip = {
  signature: 'prove-sig',
  logs: logsFrom(KISS_PROGRAM_ID.toBase58(), [
    `Program log: tripped cover=${address.toBase58()} price=18310000000 conf=900000 expo=-8 publish_time=${start + 600}`,
  ]),
  instructions: [],
};
const close = {
  signature: 'close-sig',
  logs: logsFrom(KISS_PROGRAM_ID.toBase58(), [`Program log: closed cover=${address.toBase58()}`]),
  instructions: [],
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
      logs: logsFrom(KISS_PROGRAM_ID.toBase58(), [
        `Program log: expired cover=${address.toBase58()}`,
      ]),
      instructions: [],
    };
    expect(coverFromTransactions(address, [fill, expired])?.cover.status).toBe('expired');
    const other = Keypair.generate().publicKey;
    expect(coverFromTransactions(other, [fill, trip])).toBeNull();
    expect(
      coverFromTransactions(address, [{ ...fill, instructions: [fillInstruction] }]),
    ).toBeNull();
    // A quote whose window disagrees with the fill's log is not this cover's quote.
    const wrong = fill.logs[1]?.replace(`..${quote.windowEnd}`, `..${quote.windowEnd + 1}`) ?? '';
    expect(
      coverFromTransactions(address, [
        { ...fill, logs: logsFrom(KISS_PROGRAM_ID.toBase58(), [wrong]) },
      ]),
    ).toBeNull();
  });

  it('ignores another program impersonating Kiss in a cover’s history', () => {
    const foreign = Keypair.generate().publicKey.toBase58();
    const fakeTrip = { ...trip, logs: logsFrom(foreign, [trip.logs[1] ?? '']) };
    expect(coverFromTransactions(address, [fakeTrip, fill])?.cover.status).toBe('armed');
    const fakeFill = { ...fill, logs: logsFrom(foreign, [fill.logs[1] ?? '']) };
    expect(coverFromTransactions(address, [fakeFill])).toBeNull();
    // A CPI callee cannot impersonate its Kiss caller either.
    const nested = {
      ...trip,
      logs: [
        `Program ${KISS_PROGRAM_ID} invoke [1]`,
        `Program ${foreign} invoke [2]`,
        trip.logs[1] ?? '',
        `Program ${foreign} success`,
        `Program ${KISS_PROGRAM_ID} success`,
      ],
    };
    expect(coverFromTransactions(address, [nested, fill])?.cover.status).toBe('armed');
  });

  it('selects the signed quote for this cover when a transaction checks several quotes', () => {
    const other = encodeQuote({ ...quote, nonce: quote.nonce + 1n, barrier: 1n });
    const check = Ed25519Program.createInstructionWithPublicKey({
      publicKey: MAKER.publicKey.toBytes(),
      message: other,
      signature: ed25519Signer(MAKER).sign(other),
    });
    expect(
      coverFromTransactions(address, [
        { ...fill, instructions: [instruction(check), ...fill.instructions] },
      ])?.cover.barrier,
    ).toBe(quote.barrier);
    expect(
      coverFromTransactions(address, [
        { ...fill, instructions: [instruction(check), fillInstruction] },
      ]),
    ).toBeNull();
    // Even another signed quote for the same maker/nonce cannot override the adjacent one.
    const decoy = encodeQuote({ ...quote, barrier: 1n });
    const earlier = instruction(
      Ed25519Program.createInstructionWithPublicKey({
        publicKey: MAKER.publicKey.toBytes(),
        message: decoy,
        signature: ed25519Signer(MAKER).sign(decoy),
      }),
    );
    expect(
      coverFromTransactions(address, [{ ...fill, instructions: [earlier, ...fill.instructions] }])
        ?.cover.barrier,
    ).toBe(quote.barrier);
  });

  it('rejects redirected signature bytes and a quote checked under another signer', () => {
    for (const at of [4, 8, 14]) {
      const data = Uint8Array.from(ed25519.data);
      new DataView(data.buffer).setUint16(at, 0, true);
      expect(
        coverFromTransactions(address, [
          { ...fill, instructions: [{ ...instruction(ed25519), data }, fillInstruction] },
        ]),
      ).toBeNull();
    }
    const other = Keypair.generate();
    const wrongSigner = Ed25519Program.createInstructionWithPublicKey({
      publicKey: other.publicKey.toBytes(),
      message,
      signature: ed25519Signer(other).sign(message),
    });
    expect(
      coverFromTransactions(address, [
        { ...fill, instructions: [instruction(wrongSigner), fillInstruction] },
      ]),
    ).toBeNull();
  });

  it('resumes the caller’s logs after a CPI and ignores messages outside an invocation', () => {
    const foreign = Keypair.generate().publicKey.toBase58();
    expect(
      programLogs(
        [
          'Program log: before',
          `Program ${KISS_PROGRAM_ID} invoke [1]`,
          'Program log: own',
          `Program ${foreign} invoke [2]`,
          'Program log: foreign',
          `Program ${foreign} failed: rejected`,
          'Program log: resumed',
          `Program ${KISS_PROGRAM_ID} success`,
          'Program log: after',
        ],
        KISS_PROGRAM_ID,
      ),
    ).toEqual(['Program log: own', 'Program log: resumed']);
  });
});
