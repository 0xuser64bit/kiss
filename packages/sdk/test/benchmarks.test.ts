import { describe, expect, it } from 'vitest';
import { BENCHMARKS_URL, benchmarksRange, FEEDS } from '../src/index.ts';

// The shape Benchmarks answered with on 3 Oct 2026 (RESEARCH.md §1), the signed bytes shortened.
const entry = (publishTime: number, price: string) => ({
  binary: { encoding: 'base64', data: [`UE5BVQ${publishTime}`] },
  parsed: [
    {
      id: FEEDS['SOL/USD'].slice(2),
      price: { price, conf: '1583468', expo: -8, publish_time: publishTime },
      ema_price: { price, conf: '1551587', expo: -8, publish_time: publishTime },
      metadata: { prev_publish_time: publishTime - 1, slot: 1 },
    },
  ],
});

describe('Benchmarks (PROTOCOL.md §9, sweep)', () => {
  it('asks for one interval with the key, and returns the signed updates oldest first', async () => {
    const asked: Array<{ url: string; auth: string | null }> = [];
    const fake = (async (url: string, init?: RequestInit) => {
      asked.push({ url, auth: new Headers(init?.headers).get('authorization') });
      return Response.json([
        entry(1_791_036_095, '11942000000'),
        entry(1_791_036_094, '11943000000'),
      ]);
    }) as typeof fetch;
    const updates = await benchmarksRange(
      { baseUrl: `${BENCHMARKS_URL}/`, apiKey: 'test-key', fetch: fake },
      [FEEDS['SOL/USD']],
      1_791_036_094.7,
      60,
    );
    expect(asked).toEqual([
      {
        url: `${BENCHMARKS_URL}/v1/updates/price/1791036094/60?ids=${FEEDS['SOL/USD']}&parsed=true&encoding=base64`,
        auth: 'Bearer test-key',
      },
    ]);
    expect(updates.map((u) => u.ticks[0]?.publishTime)).toEqual([1_791_036_094, 1_791_036_095]);
    expect(updates[0]?.ticks[0]).toEqual({
      feedId: FEEDS['SOL/USD'],
      price: 11_943_000_000n,
      conf: 1_583_468n,
      expo: -8,
      publishTime: 1_791_036_094,
    });
    expect(updates[0]?.data).toEqual(['UE5BVQ1791036094']);
  });

  it('refuses intervals Benchmarks does not serve, and surfaces HTTP errors', async () => {
    const b = {
      baseUrl: BENCHMARKS_URL,
      apiKey: 'k',
      fetch: (async () => new Response('no', { status: 401 })) as typeof fetch,
    };
    for (const seconds of [0, 61, 1.5]) {
      await expect(benchmarksRange(b, [FEEDS['SOL/USD']], 1, seconds)).rejects.toThrow(RangeError);
    }
    await expect(benchmarksRange(b, [FEEDS['SOL/USD']], 1, 60)).rejects.toThrow('HTTP 401');
  });
});
