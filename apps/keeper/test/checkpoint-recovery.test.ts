import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type HermesUpdate, proofDeadline } from '@kiss/sdk';
import { expect, it } from 'vitest';
import { createCoverageStore } from '../src/checkpoint.ts';
import { coverLifetime } from '../src/coverage.ts';
import { createSweeper } from '../src/sweep.ts';
import { scope, watched } from './coverage-fixtures.ts';

// Removing restore (or replaying checked prefixes) must miss this touch under default grace.
it.each([undefined, 1_010])(
  'recovers a mostly observed day with an old gap at %s',
  async (oldGap) => {
    const dir = mkdtempSync(join(tmpdir(), 'kiss-coverage-'));
    const w = watched();
    let now = w.cover.windowEnd - 60;
    let paid = false;
    let requests = 0;
    const deps = {
      now: () => now,
      armed: () => (paid ? [] : [w]),
      fetchRange: async (
        feedId: string,
        from: number,
        seconds: number,
      ): Promise<HermesUpdate[]> => {
        requests++;
        return Array.from({ length: seconds }, (_, i) => ({
          ticks: [
            {
              feedId,
              price: from + i === (oldGap ?? 87_380) ? 99n : 101n,
              conf: 0n,
              expo: -8,
              publishTime: from + i,
            },
          ],
          data: ['cHJpY2U='],
        }));
      },
      prove: async () => {
        paid = true;
        return [];
      },
    };
    try {
      const store = createCoverageStore(dir, scope);
      const running = createSweeper({
        ...deps,
        restore: store.restore,
        invalidate: store.invalidate,
      });
      running.watch(w);
      for (let t = 1_000; t <= now; t++) {
        running.onLiveTick(w.cover.feedId, t, [w], t === oldGap ? [w] : []);
      }
      await store.save(running.snapshot(), now);
      // Crash: no final save. Restart beyond the window, preserving only durable progress.
      now = 87_429;
      const restartedStore = createCoverageStore(dir, scope);
      const restarted = createSweeper({
        ...deps,
        restore: restartedStore.restore,
        invalidate: restartedStore.invalidate,
      });
      restarted.watch(w);
      now += 5;
      while (!paid && now <= proofDeadline(w.cover)) {
        await restarted.step();
        now += 1.2;
      }
      expect(paid).toBe(true);
      expect(requests).toBeLessThanOrEqual(3);
      expect(now).toBeLessThan(87_999);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  // A day-long sweep simulation needs headroom on a loaded runner; the assertions are unchanged.
  20_000,
);

it.each([
  { mode: 'first crossing', from: 1_000, to: 1_100 },
  { mode: 'skipped jump', from: 1_001, to: 1_010 },
  { mode: 'push before Hermes', from: 1_000, to: 1_100 },
])('keeps unobserved history before $mode across restart', async ({ mode, from, to }) => {
  const dir = mkdtempSync(join(tmpdir(), 'kiss-prefix-'));
  const w = watched({ windowEnd: 2_000 });
  const deps = {
    now: () => 1_200,
    armed: () => [w],
    fetchRange: async (): Promise<HermesUpdate[]> => [],
    prove: async () => [],
  };
  try {
    const store = createCoverageStore(dir, scope);
    const s = createSweeper({ ...deps, invalidate: store.invalidate });
    s.watch(w);
    if (mode === 'skipped jump') s.onLiveTick(w.cover.feedId, 1_000, [w]);
    if (mode === 'push before Hermes') s.onFailedProof([w], to);
    else s.onLiveTick(w.cover.feedId, to, [w], [w]);
    await store.save(s.snapshot(), 1_200);
    expect(createCoverageStore(dir, scope).restore(w, 1_201)?.gaps).toEqual([[from, to]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('preserves expired uncertainty when the running clock rolls back before save/restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiss-rollback-'));
  const w = watched({ windowEnd: 2_000 });
  let now = 2_495;
  try {
    const store = createCoverageStore(dir, scope);
    await store.save(
      [
        {
          address: w.address.toBase58(),
          lifetime: coverLifetime(w),
          start: 1_000,
          end: 2_000,
          deadline: 2_600,
          frontier: 2_000,
          gaps: [[1_010, 1_010]],
          at: now,
        },
      ],
      now,
    );
    const s = createSweeper({
      now: () => now,
      armed: () => [w],
      restore: store.restore,
      invalidate: store.invalidate,
      fetchRange: async () => [],
      prove: async () => [],
    });
    s.watch(w);
    now = 2_601;
    expect(await s.step()).toBe(false);
    expect(s.backlog()).toBe(0);
    expect(s.expiredUncheckedSecs()).toBe(1);
    now = 2_599;
    s.watch(w);
    await store.save(s.snapshot(), now);
    expect(createCoverageStore(dir, scope).restore(w, 2_600)?.gaps).toEqual([[1_010, 1_010]]);
    expect(s.backlog()).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
