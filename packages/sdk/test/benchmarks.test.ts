import { describe, expect, it } from 'vitest';
import { BENCHMARKS_URL, benchmarksRange, FEEDS } from '../src/index.ts';

// The shape Benchmarks answered with on 3 Oct 2026 (RESEARCH.md §1), the signed bytes shortened.
const entry = (publishTime: number, price: string) => ({
  binary: { encoding: 'base64', data: [btoa(`PNAU${publishTime}`)] },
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
    expect(updates[0]?.data).toEqual(entry(1_791_036_094, '11943000000').binary.data);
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

  const valid = entry(1_010, '11943000000');
  const price = valid.parsed[0]?.price;
  const malformed: Array<[string, unknown]> = [
    ['missing fields', [{}]],
    ['null entry', [null]],
    ['empty answer', []],
    ['missing prices', [{ binary: valid.binary }]],
    ['empty prices', [{ ...valid, parsed: [] }]],
    ['missing binary', [{ parsed: valid.parsed }]],
    ['empty binary', [{ ...valid, binary: { encoding: 'base64', data: [] } }]],
    ['wrong encoding', [{ ...valid, binary: { ...valid.binary, encoding: 'hex' } }]],
    ['bad base64', [{ ...valid, binary: { encoding: 'base64', data: ['!'] } }]],
    ['empty bytes', [{ ...valid, binary: { encoding: 'base64', data: [''] } }]],
    ['wrong feed', [{ ...valid, parsed: [{ id: FEEDS['BTC/USD'], price }] }]],
    [
      'conflicting duplicate feed',
      [
        {
          ...valid,
          parsed: [
            ...valid.parsed,
            { id: FEEDS['SOL/USD'], price: { ...price, price: '11944000000' } },
          ],
        },
      ],
    ],
    ...[
      { price: '0' },
      { price: '9223372036854775808' },
      { price: 11943000000 },
      { conf: '-1' },
      { conf: '18446744073709551616' },
      { conf: '1.5' },
      { expo: -8.5 },
      { expo: 2147483648 },
      { publish_time: '1010' },
      { publish_time: 1010.5 },
      { publish_time: Number.MAX_SAFE_INTEGER + 1 },
    ].map((over): [string, unknown] => [
      'invalid scalar',
      [{ ...valid, parsed: [{ id: FEEDS['SOL/USD'], price: { ...price, ...over } }] }],
    ]),
  ];
  it.each(malformed)('rejects malformed history: %s', async (_name, body) => {
    await expect(
      benchmarksRange(
        { baseUrl: BENCHMARKS_URL, apiKey: 'test', fetch: async () => Response.json(body) },
        [FEEDS['SOL/USD']],
        1_000,
        60,
      ),
    ).rejects.toThrow();
  });

  it('accepts an identical repeated feed, yielding one tick, and keeps its signed bytes', async () => {
    // Benchmarks repeated a feed within one entry with the same terms on 8 Dec 2026; the sweep
    // must still read the entry (PROTOCOL.md §9).
    const repeated = { ...valid, parsed: [...valid.parsed, ...valid.parsed] };
    const [update] = await benchmarksRange(
      {
        baseUrl: BENCHMARKS_URL,
        apiKey: 'test',
        fetch: async () => Response.json([repeated]),
      },
      [FEEDS['SOL/USD']],
      1_000,
      60,
    );
    expect(update?.ticks).toEqual([
      {
        feedId: FEEDS['SOL/USD'],
        price: 11_943_000_000n,
        conf: 1_583_468n,
        expo: -8,
        publishTime: 1_010,
      },
    ]);
    expect(update?.data).toEqual(repeated.binary.data);
  });

  it('requires every requested feed and accepts exact integer-domain boundaries', async () => {
    const b = {
      baseUrl: BENCHMARKS_URL,
      apiKey: 'test',
      fetch: async () => Response.json([valid]),
    };
    await expect(
      benchmarksRange(b, [FEEDS['SOL/USD'], FEEDS['BTC/USD']], 1_000, 60),
    ).rejects.toThrow('malformed update');
    const boundary = {
      ...valid,
      parsed: [
        {
          id: FEEDS['SOL/USD'],
          price: {
            price: '9223372036854775807',
            conf: '18446744073709551615',
            expo: -(2 ** 31),
            publish_time: Number.MAX_SAFE_INTEGER,
          },
        },
      ],
    };
    const [update] = await benchmarksRange(
      { ...b, fetch: async () => Response.json([boundary]) },
      [FEEDS['SOL/USD']],
      1_000,
      60,
    );
    expect(update?.ticks[0]).toMatchObject({
      price: 9_223_372_036_854_775_807n,
      conf: 18_446_744_073_709_551_615n,
      expo: -(2 ** 31),
      publishTime: Number.MAX_SAFE_INTEGER,
    });
  });
});
