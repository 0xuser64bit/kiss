import type { HermesUpdate } from '@kiss/sdk';
import { expect, it } from 'vitest';
import { coverLifetime } from '../src/coverage.ts';
import { createSweeper } from '../src/sweep.ts';
import { watched } from './coverage-fixtures.ts';

const w = watched();
const saved = {
  address: w.address.toBase58(),
  lifetime: coverLifetime(w),
  start: 1_000,
  end: 87_399,
  deadline: 87_999,
  frontier: 1_100,
  gaps: [[1_010, 1_010]] as const,
  at: 1_200,
};
const deps = {
  now: () => 1_200,
  armed: () => [w],
  fetchRange: async (): Promise<HermesUpdate[]> => [],
  prove: async () => [],
};

it('restores checked frontier without forgetting an older proof gap', () => {
  const s = createSweeper({ ...deps, restore: () => saved });
  s.watch(w);
  expect(s.snapshot()[0]?.frontier).toBe(1_100);
  expect(s.backlog()).toBe(1);
});

it('does not restore another lifetime or a future checkpoint', () => {
  for (const r of [
    { ...saved, lifetime: 'b'.repeat(64) },
    { ...saved, at: 1_201 },
  ]) {
    const s = createSweeper({ ...deps, restore: () => r });
    s.watch(w);
    expect(s.snapshot()[0]?.frontier).toBe(999);
  }
});

it('replays recent suffix and preserves pending/failed out-of-order proofs', () => {
  const s = createSweeper(deps);
  s.watch(w);
  for (let t = 1_000; t <= 1_200; t++) s.onLiveTick(w.cover.feedId, t, [w]);
  s.onLiveTick(w.cover.feedId, 1_190, [w], [w]);
  expect(s.snapshot()[0]?.frontier).toBe(1_195);
  expect(s.snapshot()[0]?.gaps).toEqual([[1_190, 1_190]]);
  s.onFailedProof([w], 1_190);
  expect(s.snapshot()[0]?.gaps).toEqual([[1_190, 1_195]]);
});

it('does not erase a new skipped gap when an older fetch completes', async () => {
  let resolve: (x: HermesUpdate[]) => void = () => {};
  const s = createSweeper({
    ...deps,
    fetchRange: () =>
      new Promise((r) => {
        resolve = r;
      }),
  });
  s.watch(w);
  s.onLiveTick(w.cover.feedId, 1_050, [w]);
  const pending = s.step();
  s.onLiveTick(w.cover.feedId, 1_010, [w], [w]);
  resolve([
    {
      ticks: [{ feedId: w.cover.feedId, price: 101n, conf: 0n, expo: -8, publishTime: 1_010 }],
      data: ['cHJpY2U='],
    },
  ]);
  await pending;
  expect(s.snapshot()[0]?.gaps).toContainEqual([1_000, 1_049]);
});

it('does not let an old lifetime fetch or failed proof mutate a refill', async () => {
  let resolve: (x: HermesUpdate[]) => void = () => {};
  const s = createSweeper({
    ...deps,
    fetchRange: () =>
      new Promise((r) => {
        resolve = r;
      }),
  });
  s.watch(w);
  s.onLiveTick(w.cover.feedId, 1_050, [w]);
  const pending = s.step();
  const refill = { ...w, cover: { ...w.cover, nonce: 2n } };
  s.watch(refill);
  s.onFailedProof([w], 1_090);
  resolve([]);
  await pending;
  expect(s.snapshot()[0]?.lifetime).toBe(coverLifetime(refill));
  expect(s.snapshot()[0]?.gaps).toEqual([[1_000, 1_050]]);
});

it('journals invalidations before they become accepted coverage', () => {
  let called = false;
  const s = createSweeper({
    ...deps,
    invalidate: () => {
      expect(s.backlog()).toBe(0);
      called = true;
    },
  });
  s.watch(w);
  s.onLiveTick(w.cover.feedId, 1_010, [w]);
  expect(called).toBe(true);
  expect(s.backlog()).toBe(10);
});

it('preserves a concurrent late gap while an older historical proof completes', async () => {
  let finish: (failed: (typeof w)[]) => void = () => {};
  const s = createSweeper({
    ...deps,
    fetchRange: async () => [
      {
        ticks: [{ feedId: w.cover.feedId, price: 99n, conf: 0n, expo: -8, publishTime: 1_010 }],
        data: ['cHJpY2U='],
      },
    ],
    prove: () =>
      new Promise((r) => {
        finish = r;
      }),
  });
  s.watch(w);
  s.onLiveTick(w.cover.feedId, 1_050, [w]);
  const pending = s.step();
  await Promise.resolve();
  s.onLiveTick(w.cover.feedId, 1_020, [w], [w]);
  finish([w]);
  await pending;
  expect(s.snapshot()[0]?.gaps).toContainEqual([1_000, 1_049]);
});
