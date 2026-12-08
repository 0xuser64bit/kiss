import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createCoverageStore } from '../src/checkpoint.ts';
import { encodeInvalidation } from '../src/checkpoint-codec.ts';
import { coverLifetime } from '../src/coverage.ts';
import { recoveryBudget } from '../src/recovery.ts';
import { scope, watched } from './coverage-fixtures.ts';

const dirs: string[] = [];
const dir = () => {
  const d = fs.mkdtempSync(join(tmpdir(), 'kiss-checkpoint-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const w = watched();
const record = {
  address: w.address.toBase58(),
  lifetime: coverLifetime(w),
  start: 1_000,
  end: 87_399,
  deadline: 87_999,
  frontier: 1_100,
  gaps: [],
  at: 1_200,
};

it('restores only matching Armed lifetime on a non-rolled-back cluster clock', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  const reopened = createCoverageStore(d, scope);
  expect(reopened.restore(w, 1_201)?.frontier).toBe(1_100);
  expect(reopened.restore(w, 1_199)).toBeUndefined();
  expect(reopened.restore({ ...w, cover: { ...w.cover, nonce: 2n } }, 1_201)).toBeUndefined();
  expect(
    reopened.restore({ ...w, cover: { ...w.cover, status: 'expired' } }, 1_201),
  ).toBeUndefined();
  expect(
    createCoverageStore(d, { ...scope, usdcMint: watched().address.toBase58() }).restore(w, 1_201),
  ).toBeUndefined();
});

it('journals a late crossing across a crash before the next save', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  store.invalidate(w, [1_050, 1_050]);
  expect(createCoverageStore(d, scope).restore(w, 1_201)?.gaps).toEqual([[1_050, 1_050]]);
});

it('preserves invalidations newer than an already captured snapshot', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([{ ...record, gaps: [[1_050, 1_050]] }], 1_200); // S0 unknown
  const pending = store.save([record], 1_201); // S1 captured checked, not yet written
  store.invalidate(w, [1_050, 1_050]);
  await pending;
  expect(createCoverageStore(d, scope).restore(w, 1_202)?.gaps).toEqual([[1_050, 1_050]]);
  expect(store.durable(w, 1_202)?.gaps).toEqual([[1_050, 1_050]]);
});

it('retains absent unexpired records but never creates watches or restores expired ones', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  await store.save([], 1_201);
  expect(createCoverageStore(d, scope).restore(w, 1_202)?.frontier).toBe(1_100);
  await store.save([], 88_000);
  expect(createCoverageStore(d, scope).restore(w, 88_000)).toBeUndefined();
});

it('includes journal invalidations for absent records before compaction acknowledges them', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  store.invalidate(w, [1_050, 1_050]);
  await store.save([], 1_201);
  expect(createCoverageStore(d, scope).restore(w, 1_202)?.gaps).toEqual([[1_050, 1_050]]);
});

it('rejects a missing journal beside an existing snapshot', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  store.invalidate(w, [1_050, 1_050]);
  fs.unlinkSync(join(d, 'journal.jsonl'));
  const reopened = createCoverageStore(d, scope);
  expect(reopened.restore(w, 1_201)).toBeUndefined();
  expect(reopened.health(1_201).ok).toBe(false);
});

it.each(['snapshot', 'journal'])(
  'rejects truncated %s visibly, replacing only with full recovery',
  async (file) => {
    const d = dir();
    const store = createCoverageStore(d, scope);
    await store.save([record], 1_200);
    fs.writeFileSync(join(d, `${file}.json${file === 'journal' ? 'l' : ''}`), '{');
    const broken = createCoverageStore(d, scope);
    expect(broken.restore(w, 1_201)).toBeUndefined();
    expect(broken.health(1_201).ok).toBe(false);
    await broken.save([{ ...record, frontier: 999 }], 1_201);
    expect(createCoverageStore(d, scope).restore(w, 1_202)?.frontier).toBe(999);
  },
);

it('fails closed on IO failure without losing the last complete snapshot', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  const spy = vi.spyOn(fs, 'renameSync').mockImplementation(() => {
    throw new Error('disk failure');
  });
  await store.save([{ ...record, frontier: 1_150 }], 1_205);
  expect(store.health(1_205).ok).toBe(false);
  spy.mockRestore();
  expect(createCoverageStore(d, scope).restore(w, 1_206)?.frontier).toBe(1_100);
  await store.save([record], 1_206);
  expect(store.health(1_206).ok).toBe(true);
  expect(store.health(1_217).ok).toBe(false);
});

it('does not report success after rename if directory fsync fails', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  const original = fs.fsyncSync;
  vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
    if (fs.fstatSync(fd).isDirectory()) throw new Error('directory fsync failure');
    original(fd);
  });
  await store.save([{ ...record, frontier: 1_150 }], 1_205);
  expect(store.health(1_205).ok).toBe(false);
  expect(store.durable(w, 1_206)?.frontier).toBe(1_100);
});

it('retains failed invalidations in memory and cannot acknowledge an older queued save', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  const pending = store.save([record], 1_205);
  const spy = vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {
    throw new Error('fsync failure');
  });
  store.invalidate(w, [1_050, 1_050]);
  spy.mockRestore();
  await pending;
  expect(store.health(1_205).ok).toBe(false);
  expect(store.durable(w, 1_206)?.gaps).toEqual([[1_050, 1_050]]);
  await store.save([{ ...record, gaps: [[1_050, 1_050]] }], 1_206);
  expect(store.health(1_206).ok).toBe(true);
});

it('preserves an absent cover from an earlier queued capture', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  const first = store.save([record], 1_200);
  const second = store.save([], 1_201);
  await Promise.all([first, second]);
  expect(createCoverageStore(d, scope).restore(w, 1_202)?.frontier).toBe(1_100);
});

it('keeps a newer invalidation if journal compaction fails after snapshot replacement', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  const pending = store.save([record], 1_201);
  store.invalidate(w, [1_050, 1_050]);
  const original = fs.renameSync;
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (String(to).endsWith('journal.jsonl')) throw new Error('compaction failure');
    original(from, to);
  });
  await pending;
  expect(store.health(1_201).ok).toBe(false);
  expect(createCoverageStore(d, scope).restore(w, 1_202)?.gaps).toEqual([[1_050, 1_050]]);
});

it('does not replace the last good file with excessive coverage', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  await store.save([{ ...record, gaps: Array(100_001).fill([1_050, 1_050]) }], 1_205);
  expect(store.health(1_205).ok).toBe(false);
  expect(createCoverageStore(d, scope).restore(w, 1_206)?.frontier).toBe(1_100);
});

it('fails closed on directory fsync after journal replacement', async () => {
  const d = dir();
  const store = createCoverageStore(d, scope);
  await store.save([record], 1_200);
  store.invalidate(w, [1_010, 1_010]);
  const sync = fs.fsyncSync;
  let calls = 0;
  vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
    if (++calls === 4) throw new Error('journal directory sync failed');
    sync(fd);
  });
  await store.save([{ ...record, gaps: [[1_010, 1_010]] }], 1_205);
  expect(store.health(1_205).ok).toBe(false);
  vi.restoreAllMocks();
  expect(createCoverageStore(d, scope).restore(w, 1_206)?.gaps).toEqual([[1_010, 1_010]]);
});

it('bounds the in-memory journal and never certifies coverage after dropping an invalidation', async () => {
  const d = dir();
  // A tiny cap stands in for MAX_JOURNAL_RECORDS: ~100k invalidations while persistence is down
  // would otherwise grow this array without limit (SECURITY.md, bounded memory).
  const store = createCoverageStore(d, scope, { maxJournalRecords: 3 });
  await store.save([record], 1_200);
  store.invalidate(w, [1_050, 1_050]);
  store.invalidate(w, [1_055, 1_055]);
  store.invalidate(w, [1_060, 1_060]);
  // The fourth overflows: it is dropped, and the store must stay closed to success forever.
  store.invalidate(w, [1_065, 1_065]);
  expect(store.health(1_200).ok).toBe(false);
  // A later save must not clear the error nor claim the dropped second is checked.
  await store.save([{ ...record, gaps: [[1_050, 1_050]] }], 1_201);
  expect(store.health(1_201).ok).toBe(false);
  const reopened = createCoverageStore(d, scope);
  expect(reopened.health(1_202).ok).toBe(false);
  expect(reopened.restore(w, 1_202)).toBeUndefined();
});

it('computes restart health without a cover-by-journal cross product', async () => {
  const d = dir();
  const covers = Array.from({ length: 2_000 }, () => watched({ windowEnd: 2_000_000 }));
  const records = covers.map((x) => ({
    ...record,
    address: x.address.toBase58(),
    lifetime: coverLifetime(x),
    end: 2_000_000,
    deadline: 2_000_600,
    frontier: 1_900,
    at: 1_950,
  }));
  const first = records[0];
  if (!first) throw new Error('empty fixture');
  await createCoverageStore(d, scope).save(records, 1_950);
  fs.writeFileSync(
    join(d, 'journal.jsonl'),
    Array.from({ length: 30_000 }, (_, i) =>
      encodeInvalidation({
        version: 1,
        scope,
        seq: i + 1,
        address: first.address,
        lifetime: first.lifetime,
        range: [1_010, 1_010],
      }),
    ).join(''),
  );
  const reopened = createCoverageStore(d, scope);
  const at = performance.now();
  const verdict = recoveryBudget(covers, reopened.durable, [], 1_950);
  const elapsed = performance.now() - at;
  expect(verdict.requests).toBe(4_001);
  expect(verdict.atRisk).toBe(0);
  // Large margin over indexed work; the unindexed actual code blocks for several seconds.
  expect(elapsed).toBeLessThan(500);
}, 20_000);
