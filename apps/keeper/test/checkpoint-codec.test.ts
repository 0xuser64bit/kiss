import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  CHECKPOINT_BYTES,
  decodeJournal,
  decodeSnapshot,
  encodeInvalidation,
  encodeSnapshot,
} from '../src/checkpoint-codec.ts';
import { coverLifetime } from '../src/coverage.ts';
import { scope, watched } from './coverage-fixtures.ts';

const w = watched();
const record = {
  address: w.address.toBase58(),
  lifetime: 'a'.repeat(64),
  start: 1_000,
  end: 87_399,
  deadline: 87_999,
  frontier: 1_100,
  gaps: [[1_010, 1_011]] as const,
  at: 1_200,
};
const snapshot = { version: 1 as const, scope, seq: 0, at: 1_200, records: [record] };
function signed(payload: unknown) {
  return JSON.stringify({
    payload,
    checksum: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
  });
}

it('binds every immutable cover field but no terminal fields into identity', () => {
  const id = coverLifetime(w);
  for (const [field, value] of Object.entries({
    nonce: 2n,
    payout: 20_000_000n,
    premium: 5n,
    barrier: 101n,
    windowStart: 1_001,
    windowEnd: 88_000,
    graceSecs: 601,
    maxConfBps: 51,
    direction: 'up',
    expo: -9,
    feedId: 'b'.repeat(64),
    bump: 254,
    maker: watched().cover.maker,
    buyer: watched().cover.buyer,
  })) {
    expect(coverLifetime({ ...w, cover: { ...w.cover, [field]: value } })).not.toBe(id);
  }
  expect(coverLifetime({ ...w, cover: { ...w.cover, status: 'tripped', tripPrice: 99n } })).toBe(
    id,
  );
});

it('roundtrips bounded ordered coverage without losing any unknown second', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1_000, max: 1_100 }), (t) => {
      const s = { ...snapshot, records: [{ ...record, gaps: [[t, t] as const] }] };
      expect(decodeSnapshot(encodeSnapshot(s), scope)).toEqual(s);
    }),
  );
});

it.each([
  { ...record, frontier: 999.5 },
  { ...record, frontier: 87_400 },
  { ...record, gaps: [[999, 1_000]] },
  { ...record, gaps: [[1_100, 1_101]] },
  {
    ...record,
    gaps: [
      [1_020, 1_021],
      [1_010, 1_011],
    ],
  },
  {
    ...record,
    gaps: [
      [1_010, 1_011],
      [1_012, 1_013],
    ],
  },
  { ...record, gaps: [[1_020, 1_010]] },
  { ...record, deadline: 87_398 },
  { ...record, at: 1_201 },
  { ...record, lifetime: 'bad' },
  { ...record, address: 'bad' },
  { ...record, extra: true },
])('rejects malformed coverage even with a valid checksum: %s', (bad) => {
  expect(() => decodeSnapshot(signed({ ...snapshot, records: [bad] }), scope)).toThrow();
});

it('rejects duplicate/excessive records, wrong scopes and accidental corruption', () => {
  expect(() => decodeSnapshot(signed({ ...snapshot, records: [record, record] }), scope)).toThrow();
  expect(() =>
    decodeSnapshot(signed({ ...snapshot, records: Array(10_001).fill(record) }), scope),
  ).toThrow();
  expect(() =>
    decodeSnapshot(encodeSnapshot(snapshot), { ...scope, genesis: watched().address.toBase58() }),
  ).toThrow();
  expect(() => decodeSnapshot(encodeSnapshot(snapshot).replace('1010', '1011'), scope)).toThrow();
  expect(() => decodeSnapshot(' '.repeat(16 * 1024 * 1024 + 1), scope)).toThrow();
  expect(() => decodeSnapshot(signed({ ...snapshot, version: 2 }), scope)).toThrow();
  const manyRanges = Array.from(
    { length: 100_000 },
    (_, i) => [1_000 + i * 2, 1_000 + i * 2] as const,
  );
  const big = {
    ...record,
    end: 300_000,
    deadline: 300_600,
    frontier: 201_000,
    at: 201_005,
    gaps: manyRanges,
  };
  expect(
    decodeSnapshot(encodeSnapshot({ ...snapshot, at: 201_005, records: [big] }), scope).records[0]
      ?.gaps,
  ).toHaveLength(100_000);
  expect(() =>
    decodeSnapshot(
      signed({
        ...snapshot,
        at: 201_007,
        records: [
          big,
          {
            ...big,
            address: watched().address.toBase58(),
            gaps: [[201_002, 201_002]],
            frontier: 201_002,
            at: 201_007,
          },
        ],
      }),
      scope,
    ),
  ).toThrow();
});

it('requires complete, strictly increasing journal records with scope binding', () => {
  const r = {
    version: 1 as const,
    scope,
    seq: 1,
    address: record.address,
    lifetime: record.lifetime,
    range: [1_010, 1_010] as const,
  };
  const line = encodeInvalidation(r);
  expect(decodeJournal(line, scope)).toEqual([r]);
  expect(() => decodeJournal(line.slice(0, -1), scope)).toThrow();
  expect(() => decodeJournal(line + line, scope)).toThrow();
  expect(() =>
    decodeJournal(line, { ...scope, programId: watched().address.toBase58() }),
  ).toThrow();
  expect(() => decodeJournal(`${signed({ ...r, range: [10, 1] })}\n`, scope)).toThrow();
  expect(() => decodeJournal(line.replace('1010', '1011'), scope)).toThrow();
  const bounded = `${line.trimEnd()}${' '.repeat(CHECKPOINT_BYTES - Buffer.byteLength(line))}\n`;
  expect(Buffer.byteLength(bounded)).toBe(CHECKPOINT_BYTES);
  expect(decodeJournal(bounded, scope)).toEqual([r]);
  expect(() => decodeJournal(`${bounded} `, scope)).toThrow();
});
