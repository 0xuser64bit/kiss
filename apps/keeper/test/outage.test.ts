import { FEEDS } from '@kiss/sdk';
import { describe, expect, it } from 'vitest';
import { createSweeper } from '../src/sweep.ts';
import { cover, history } from './sweep-fixtures.ts';

describe('historical recovery without another Hermes callback', () => {
  it('opens history when the stream never produces its first tick', async () => {
    const w = cover();
    let now = 1_005;
    let watched = [w];
    const fetched: number[] = [];
    const sweeper = createSweeper({
      now: () => now,
      armed: () => watched,
      fetchRange: async (feed, from, seconds) => {
        fetched.push(from);
        return history({ 1010: 18_000_000_000n })(feed, from, seconds);
      },
      prove: async (_update, tick, covers) => {
        expect(tick.publishTime).toBe(1_010);
        expect(covers).toEqual([w]);
        watched = [];
        return [];
      },
    });
    sweeper.watch(w);
    expect(await sweeper.step()).toBe(true);
    expect(fetched).toEqual([1_000]);
    expect(sweeper.backlog()).toBe(0);
    expect(await sweeper.step()).toBe(false); // checked time is not reopened
    now = 1_015;
    expect(await sweeper.step()).toBe(true);
    expect(fetched).toEqual([1_000, 1_001]);
    expect(watched).toEqual([]);
    expect(sweeper.backlog()).toBe(0);
  });

  it('finds the final window second during a stall and preserves failed proofs', async () => {
    const w = cover({ windowStart: 1_000, windowEnd: 1_010 });
    let now = 1_005;
    let watched = [w];
    let attempts = 0;
    const sweeper = createSweeper({
      now: () => now,
      armed: () => watched,
      fetchRange: history({ 1010: 18_000_000_000n }),
      prove: async (_update, tick, covers) => {
        expect(tick.publishTime).toBe(1_010);
        attempts++;
        if (attempts === 1) return covers;
        watched = [];
        return [];
      },
    });
    sweeper.watch(w);
    sweeper.onLiveTick(FEEDS['SOL/USD'], 1_000, [w]);
    expect(await sweeper.step()).toBe(false);
    now = 1_015;
    expect(await sweeper.step()).toBe(true);
    expect(sweeper.backlog()).toBe(1);
    expect(await sweeper.step()).toBe(true);
    expect(attempts).toBe(2);
    expect(sweeper.backlog()).toBe(0);
    now = 1_020;
    expect(await sweeper.step()).toBe(false);
  });

  it('does not reopen swept seconds when a stalled stream eventually resumes', async () => {
    const w = cover();
    const sweeper = createSweeper({
      now: () => 1_065,
      armed: () => [w],
      fetchRange: history(),
      prove: async () => {
        throw new Error('no touch expected');
      },
    });
    sweeper.watch(w);
    sweeper.onLiveTick(FEEDS['SOL/USD'], 1_000, [w]);
    expect(await sweeper.step()).toBe(true); // 1,001..1,060
    expect(sweeper.backlog()).toBe(0);
    sweeper.onLiveTick(FEEDS['SOL/USD'], 1_061, [w]);
    expect(sweeper.backlog()).toBe(0);
    expect(await sweeper.step()).toBe(false);
  });
});
