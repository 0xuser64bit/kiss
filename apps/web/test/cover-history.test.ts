import {
  closeCoverIx,
  coverPda,
  encodeQuote,
  fillQuoteIx,
  KISS_PROGRAM_ID,
  proveTouchIx,
  type Quote,
  settleExpiredIx,
} from '@kiss/sdk';
import { ed25519Signer } from '@kiss/sdk/node';
import {
  type ConfirmedSignatureInfo,
  Connection,
  Ed25519Program,
  Keypair,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import { expect, it, vi } from 'vitest';
import { GOLDEN_QUOTE, MAKER } from '../../../packages/sdk/test/helpers.ts';
import { findProof, loadCoverHistory } from '../src/lib/covers.ts';

const quote = { ...GOLDEN_QUOTE, programId: KISS_PROGRAM_ID };
const address = coverPda(KISS_PROGRAM_ID, quote.maker, quote.nonce);
const start = quote.windowEnd - 86_397;
const update = Keypair.generate().publicKey;
const fillIxs = makeFillIxs(quote);
function makeFillIxs(terms: Quote) {
  const message = encodeQuote(terms);
  return [
    Ed25519Program.createInstructionWithPublicKey({
      publicKey: MAKER.publicKey.toBytes(),
      message,
      signature: ed25519Signer(MAKER).sign(message),
    }),
    fillQuoteIx(
      { programId: KISS_PROGRAM_ID, usdcMint: terms.usdcMint },
      terms.buyer,
      Keypair.generate().publicKey,
      terms.maker,
      terms.nonce,
    ),
  ];
}
function record(signature: string, line: string, slot: number, ixs: TransactionInstruction[] = []) {
  const tx = new Transaction({
    feePayer: quote.buyer,
    recentBlockhash: Keypair.generate().publicKey.toBase58(),
  });
  tx.add(
    ...(ixs.length
      ? ixs
      : [
          new TransactionInstruction({
            programId: KISS_PROGRAM_ID,
            keys: [],
            data: Buffer.alloc(8),
          }),
        ]),
  );
  return {
    signature,
    slot,
    err: null as ConfirmedSignatureInfo['err'],
    memo: null,
    response: {
      slot,
      transaction: { signatures: [signature], message: tx.compileMessage() },
      meta: {
        err: null,
        fee: 5_000,
        preBalances: [],
        postBalances: [],
        logMessages: [
          `Program ${KISS_PROGRAM_ID} invoke [1]`,
          `Program log: ${line}`,
          `Program ${KISS_PROGRAM_ID} success`,
        ],
      },
    },
  };
}
const fill = record(
  'fill',
  `fill cover=${address} window=${start}..${quote.windowEnd}`,
  1,
  fillIxs,
);
const proof = record(
  'proof',
  `tripped cover=${address} price=18310000000 conf=900000 expo=-8 publish_time=${start + 600}`,
  2,
  [
    proveTouchIx(
      { programId: KISS_PROGRAM_ID, usdcMint: quote.usdcMint },
      address,
      update,
      Keypair.generate().publicKey,
    ),
  ],
);
const close = record('close', `closed cover=${address}`, 3);
const noise = (n: number) => record(`noise-${n}`, 'unrelated', 10 + n);
function rpc(records: ReturnType<typeof record>[]) {
  const connection = new Connection('http://127.0.0.1:1');
  const signatures = vi
    .spyOn(connection, 'getSignaturesForAddress')
    .mockImplementation(async (_key, options) => {
      const at = options?.before ? records.findIndex((s) => s.signature === options.before) + 1 : 0;
      return records.slice(at, at + (options?.limit ?? 25));
    });
  const transactions = vi
    .spyOn(connection, 'getTransaction')
    .mockImplementation(
      async (signature) => records.find((s) => s.signature === signature)?.response ?? null,
    );
  return { connection, signatures, transactions };
}

it('finds the latest closed lifetime and its proof beyond 25 unrelated mentions', async () => {
  const r = rpc([...Array.from({ length: 25 }, (_, n) => noise(25 - n)), close, proof, fill]);
  expect(await loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).toMatchObject({
    fill: 'fill',
    proof: 'proof',
    close: 'close',
  });
  expect(await findProof(r.connection, KISS_PROGRAM_ID, address)).toMatchObject({
    signature: 'proof',
    priceUpdate: update.toBase58(),
    slot: 2,
  });
  expect(r.signatures.mock.calls.some(([, o]) => o?.before === 'noise-1')).toBe(true);
});

it('reports unavailable history at the scan budget instead of claiming no cover', async () => {
  const r = rpc([...Array.from({ length: 201 }, (_, n) => noise(201 - n)), close, proof, fill]);
  await expect(loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).rejects.toThrow(
    /history.*incomplete/i,
  );
  expect(r.transactions.mock.calls.length).toBeLessThanOrEqual(200);
});

it('does not silently skip unavailable successful transactions or conflicting order', async () => {
  const r = rpc([close, proof, fill]);
  r.transactions.mockResolvedValueOnce(null);
  await expect(loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).rejects.toThrow(
    /history.*unavailable/i,
  );
  const tied = rpc([close, { ...proof, slot: 1, response: { ...proof.response, slot: 1 } }, fill]);
  await expect(loadCoverHistory(tied.connection, address, KISS_PROGRAM_ID)).rejects.toThrow(
    /history.*order/i,
  );
});

it('returns missing only after exhausting available unrelated history', async () => {
  const r = rpc([noise(1)]);
  expect(await loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).toBeNull();
  expect(await findProof(r.connection, KISS_PROGRAM_ID, address)).toBeNull();
});

it('stops at the latest fill and does not link a prior lifetime proof', async () => {
  const future = {
    ...quote,
    windowEnd: quote.windowEnd + 86_400,
    validUntil: quote.validUntil + 86_400,
  };
  const fresh = record(
    'new-fill',
    `fill cover=${address} window=${start + 86_400}..${future.windowEnd}`,
    4,
    makeFillIxs(future),
  );
  const r = rpc([fresh, close, proof, fill]);
  expect(await findProof(r.connection, KISS_PROGRAM_ID, address)).toBeNull();
  expect(r.transactions).toHaveBeenCalledTimes(1);
});

it('skips failed mentions without reading them and fails closed on an incomplete lifetime', async () => {
  const r = rpc([{ ...noise(1), err: { InstructionError: [0, 'failure'] } }, close, proof, fill]);
  expect(await loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).toMatchObject({
    proof: 'proof',
  });
  expect(r.transactions.mock.calls.flat()).not.toContain('noise-1');
  const partial = rpc([close, proof]);
  await expect(loadCoverHistory(partial.connection, address, KISS_PROGRAM_ID)).rejects.toThrow(
    /history.*incomplete/i,
  );
});

it('checks the displayed lifetime before attaching a proof', async () => {
  const r = rpc([close, proof, fill]);
  const history = await loadCoverHistory(r.connection, address, KISS_PROGRAM_ID);
  expect(history).not.toBeNull();
  if (!history) throw new Error('fixture has no history');
  expect(await findProof(r.connection, KISS_PROGRAM_ID, address, history.cover)).toMatchObject({
    signature: 'proof',
  });
  await expect(
    findProof(r.connection, KISS_PROGRAM_ID, address, {
      ...history.cover,
      payout: 1n,
    }),
  ).rejects.toThrow(/history.*lifetime/i);
});

it('fails promptly when a page repeats instead of advancing its cursor', async () => {
  const r = rpc(Array.from({ length: 25 }, (_, n) => noise(25 - n)));
  r.signatures.mockImplementation(async () => Array.from({ length: 25 }, (_, n) => noise(25 - n)));
  await expect(findProof(r.connection, KISS_PROGRAM_ID, address)).rejects.toThrow(
    /history.*order/i,
  );
  expect(r.signatures).toHaveBeenCalledTimes(2);
});

const later = {
  ...quote,
  payout: 200_000_000n,
  windowEnd: quote.windowEnd + 86_400,
  validUntil: quote.validUntil + 86_400,
};
const laterFill = record(
  'later-fill',
  `fill cover=${address} window=${start + 86_400}..${later.windowEnd}`,
  4,
  makeFillIxs(later),
);
const laterExpiry = record('later-expiry', `expired cover=${address}`, 5, [
  settleExpiredIx(KISS_PROGRAM_ID, address, quote.maker),
]);
const laterClose = record('later-close', `closed cover=${address}`, 6, [
  closeCoverIx(KISS_PROGRAM_ID, address, quote.buyer),
]);

it.each([
  ['marker', ['Log truncated']],
  [
    'missing lifecycle evidence',
    [`Program ${KISS_PROGRAM_ID} invoke [1]`, `Program ${KISS_PROGRAM_ID} success`],
  ],
  ['unfinished invocation', [`Program ${KISS_PROGRAM_ID} invoke [1]`]],
])(
  'reports unavailable, not an old paid receipt/proof or missing cover, for %s',
  async (_name, logs) => {
    const hidden = [laterClose, laterExpiry, laterFill].map((r) => ({
      ...r,
      response: { ...r.response, meta: { ...r.response.meta, logMessages: logs } },
    }));
    for (const records of [hidden, [...hidden, close, proof, fill]]) {
      const r = rpc(records);
      await expect(loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).rejects.toThrow(
        /history.*(unavailable|incomplete)/i,
      );
      await expect(findProof(r.connection, KISS_PROGRAM_ID, address)).rejects.toThrow(
        /history.*(unavailable|incomplete)/i,
      );
    }
  },
);

it('rejects a hidden latest fill even when subsequent terminal logs are complete', async () => {
  const hidden = {
    ...laterFill,
    response: {
      ...laterFill.response,
      meta: { ...laterFill.response.meta, logMessages: ['Log truncated'] },
    },
  };
  const r = rpc([laterClose, laterExpiry, hidden, close, proof, fill]);
  await expect(loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).rejects.toThrow(
    /history.*(unavailable|incomplete)/i,
  );
});

it('never falls back to the old paid receipt/proof when all newer logs were truncated', async () => {
  const hidden = [laterClose, laterExpiry, laterFill].map((r) => ({
    ...r,
    response: { ...r.response, meta: { ...r.response.meta, logMessages: ['Log truncated'] } },
  }));
  const r = rpc([...hidden, close, proof, fill]);
  await expect(loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).rejects.toThrow(
    /history.*(unavailable|incomplete)/i,
  );
  await expect(findProof(r.connection, KISS_PROGRAM_ID, address)).rejects.toThrow(
    /history.*(unavailable|incomplete)/i,
  );
});

it.each([proof, laterExpiry, laterClose])(
  'does not skip an isolated successful $signature instruction without its lifecycle event',
  async (terminal) => {
    const hidden = {
      ...terminal,
      response: {
        ...terminal.response,
        meta: {
          ...terminal.response.meta,
          logMessages: [
            `Program ${KISS_PROGRAM_ID} invoke [1]`,
            `Program ${KISS_PROGRAM_ID} success`,
          ],
        },
      },
    };
    const r = rpc([hidden, fill]);
    await expect(loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).rejects.toThrow(
      /history.*(unavailable|incomplete)/i,
    );
    await expect(findProof(r.connection, KISS_PROGRAM_ID, address)).rejects.toThrow(
      /history.*(unavailable|incomplete)/i,
    );
  },
);

it('keeps a complete later expired receipt separate from the old paid lifetime', async () => {
  const r = rpc([laterClose, laterExpiry, laterFill, close, proof, fill]);
  expect(await loadCoverHistory(r.connection, address, KISS_PROGRAM_ID)).toMatchObject({
    fill: 'later-fill',
    settle: 'later-expiry',
    close: 'later-close',
    cover: { payout: 200_000_000n, status: 'expired' },
  });
  expect(await findProof(r.connection, KISS_PROGRAM_ID, address)).toBeNull();
});
