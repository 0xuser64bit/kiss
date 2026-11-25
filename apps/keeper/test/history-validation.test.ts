import { BENCHMARKS_URL, benchmarksRange } from '@kiss/sdk';
import { expect, it } from 'vitest';
import { createSweeper } from '../src/sweep.ts';
import { cover } from './sweep-fixtures.ts';

it('retains unchecked history after malformed HTTP 200 and proves after recovery', async () => {
  const w = cover({ windowEnd: 1_059 });
  let watched = [w];
  let valid = false;
  const answer = [
    {
      binary: { encoding: 'base64', data: [btoa('synthetic signed bytes')] },
      parsed: [
        {
          id: w.cover.feedId,
          price: { price: '18000000000', conf: '1000', expo: -8, publish_time: 1_010 },
        },
      ],
    },
  ];
  const sweeper = createSweeper({
    now: () => 1_065,
    armed: () => watched,
    fetchRange: (feed, from, seconds) =>
      benchmarksRange(
        {
          baseUrl: BENCHMARKS_URL,
          apiKey: 'test',
          fetch: async () => Response.json(valid ? answer : [{}]),
        },
        [feed],
        from,
        seconds,
      ),
    prove: async (_update, tick, covers) => {
      expect(tick.publishTime).toBe(1_010);
      expect(covers).toEqual([w]);
      watched = [];
      return [];
    },
  });
  sweeper.watch(w);
  await expect(sweeper.step()).rejects.toThrow();
  expect(sweeper.backlog()).toBe(60);
  valid = true;
  expect(await sweeper.step()).toBe(true);
  expect(watched).toEqual([]);
  expect(sweeper.backlog()).toBe(0);
});
