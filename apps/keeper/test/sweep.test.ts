import { type CoverAccount, FEEDS, type HermesUpdate, type PriceTick } from '@kiss/sdk';
import { Keypair } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import type { Watched } from '../src/plan.ts';
import { addRange, createSweeper, type Range, removeRange } from '../src/sweep.ts';

const SOL = FEEDS['SOL/USD'];
const cover = (over: Partial<CoverAccount> = {}): Watched => ({
  address: Keypair.generate().publicKey,
  cover: {
    maker: Keypair.generate().publicKey,
    buyer: Keypair.generate().publicKey,
    feedId: SOL,
    direction: 'down',
    barrier: 18_300_000_000n,
    expo: -8,
    windowStart: 1_000,
    windowEnd: 2_000,
    graceSecs: 600,
    maxConfBps: 50,
    payout: 10_000_000n,
    premium: 100_000n,
    nonce: 1n,
    status: 'armed',
    tripPrice: 0n,
    tripConf: 0n,
    tripPublishTime: 0,
    bump: 255,
    ...over,
  },
});

/** A Benchmarks answer: one update a second, all at `price` except where `at` says otherwise. */
const history =
  (at: Record<number, bigint> = {}, price = 18_400_000_000n) =>
  async (feedId: string, from: number, seconds: number): Promise<HermesUpdate[]> =>
    Array.from({ length: seconds }, (_, i) => ({
      ticks: [
        { feedId, price: at[from + i] ?? price, conf: 1_000n, expo: -8, publishTime: from + i },
      ],
      data: [`update@${from + i}`],
    }));

function harness(opts: { now: number; watched: Watched[]; at?: Record<number, bigint> }) {
  const fetched: Array<[number, number]> = [];
  const proved: Array<{ data: string; covers: Watched[] }> = [];
  let failNext = false;
  const state = { now: opts.now, watched: opts.watched };
  const fetchRange = history(opts.at);
  const sweeper = createSweeper({
    fetchRange: async (feedId, from, seconds) => {
      fetched.push([from, seconds]);
      return fetchRange(feedId, from, seconds);
    },
    prove: async (update: HermesUpdate, _tick: PriceTick, covers: Watched[]) => {
      proved.push({ data: update.data[0] ?? '', covers });
      if (failNext) {
        failNext = false;
        return covers;
      }
      state.watched = state.watched.filter((w) => !covers.includes(w));
      return [];
    },
    armed: () => state.watched,
    now: () => state.now,
  });
  return {
    sweeper,
    fetched,
    proved,
    state,
    failOnce: () => {
      failNext = true;
    },
  };
}

describe('ranges', () => {
  it('adds, merging overlaps and neighbours, and removes', () => {
    let r: Range[] = [];
    r = addRange(r, [10, 20]);
    r = addRange(r, [30, 40]);
    expect(r).toEqual([
      [10, 20],
      [30, 40],
    ]);
    expect(addRange(r, [21, 29])).toEqual([[10, 40]]);
    expect(addRange(r, [15, 35])).toEqual([[10, 40]]);
    expect(addRange(r, [0, 5])).toEqual([
      [0, 5],
      [10, 20],
      [30, 40],
    ]);
    expect(addRange(r, [5, 1])).toEqual(r);
    expect(removeRange(r, [15, 35])).toEqual([
      [10, 14],
      [36, 40],
    ]);
    expect(removeRange(r, [0, 100])).toEqual([]);
  });
});

describe('the sweep (PROTOCOL.md §9)', () => {
  it('re-checks what the stream passed before the keeper watched a cover, and proves from it', async () => {
    const late = cover();
    const h = harness({ now: 1_300, watched: [late], at: { 1150: 18_290_000_000n } });
    // The stream ran from before the window; the keeper heard of the cover at 1,200.
    h.sweeper.onLiveTick(SOL, 990, []);
    for (let t = 991; t <= 1_200; t++) h.sweeper.onLiveTick(SOL, t, []);
    h.sweeper.watch(late);
    expect(h.sweeper.backlog()).toBe(201); // 1,000..1,200
    expect(await h.sweeper.step()).toBe(true); // 1,000..1,059: nothing
    expect(await h.sweeper.step()).toBe(true); // 1,060..1,119: nothing
    expect(h.proved).toEqual([]);
    expect(await h.sweeper.step()).toBe(true); // 1,120..1,179: the touch at 1,150
    expect(h.fetched).toEqual([
      [1_000, 60],
      [1_060, 60],
      [1_120, 60],
    ]);
    expect(h.proved).toEqual([{ data: 'update@1150', covers: [late] }]);
    expect(h.sweeper.backlog()).toBe(0);
    expect(await h.sweeper.step()).toBe(false);
  });

  it('marks a second the stream skipped, and seconds skipped for a cover mid-proof', async () => {
    const w = cover();
    const h = harness({ now: 1_500, watched: [w] });
    h.sweeper.watch(w); // nothing streamed yet: nothing to re-check
    h.sweeper.onLiveTick(SOL, 1_100, [w]);
    // Before the first tick, everything from the window's start is unchecked.
    expect(h.sweeper.backlog()).toBe(100);
    h.sweeper.onLiveTick(SOL, 1_100, [w]); // same second again: nothing new
    h.sweeper.onLiveTick(SOL, 1_101, [w]);
    h.sweeper.onLiveTick(SOL, 1_105, [w]); // 1,102..1,104 missed
    h.sweeper.onLiveTick(SOL, 1_106, [w], [w]); // proving elsewhere: 1,106 unchecked
    h.sweeper.onLiveTick(SOL, 1_103, [w]); // out of order: ignored
    expect(h.sweeper.backlog()).toBe(100 + 3 + 1);
  });

  it('retries a failed proof’s second, and drops covers past their deadline', async () => {
    const w = cover();
    const h = harness({ now: 1_100, watched: [w], at: { 1010: 18_000_000_000n } });
    h.sweeper.onLiveTick(SOL, 1_050, []);
    h.sweeper.watch(w);
    h.failOnce();
    await h.sweeper.step();
    expect(h.proved).toHaveLength(1);
    // The failed second plus the newly eligible trailing history at 1,060..1,095.
    expect(h.sweeper.backlog()).toBe(37);
    await h.sweeper.step();
    expect(h.fetched.at(-1)).toEqual([1_010, 60]);
    expect(h.proved).toHaveLength(2);
    expect(h.sweeper.backlog()).toBe(0);

    const old = cover();
    const g = harness({ now: 1_100, watched: [old] });
    g.sweeper.onLiveTick(SOL, 1_050, []);
    g.sweeper.watch(old);
    g.state.now = 2_601; // past window_end + grace
    expect(await g.sweeper.step()).toBe(false);
    expect(g.sweeper.backlog()).toBe(0);
  });

  it('serves the nearest deadline first, never asks for seconds under 5 s old, and checks peers', async () => {
    const week = cover({ windowEnd: 600_000 });
    const soon = cover({ windowStart: 1_020, windowEnd: 1_400 });
    const h = harness({ now: 1_030, watched: [week, soon], at: { 1022: 18_200_000_000n } });
    h.sweeper.onLiveTick(SOL, 1_028, []);
    h.sweeper.watch(week);
    h.sweeper.watch(soon);
    await h.sweeper.step();
    // `soon` first, from its window start, up to now − 5.
    expect(h.fetched).toEqual([[1_020, 6]]);
    // The same update trips `week` too, whose unchecked range holds 1,022: one proof, both covers.
    expect(h.proved).toEqual([{ data: 'update@1022', covers: [week, soon] }]);
    expect(h.sweeper.backlog()).toBe(0);
  });

  it('forgets covers no longer watched, and treats one that comes back as new', async () => {
    const w = cover();
    const h = harness({ now: 1_300, watched: [w] });
    h.sweeper.onLiveTick(SOL, 1_100, []);
    h.sweeper.watch(w);
    expect(h.sweeper.backlog()).toBe(101);
    h.sweeper.retain(new Set());
    expect(h.sweeper.backlog()).toBe(0);
    h.sweeper.watch(w);
    expect(h.sweeper.backlog()).toBe(101);
  });
});
