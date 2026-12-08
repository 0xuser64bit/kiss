import { describe, expect, it } from 'vitest';
import { FEEDS, hermesLatest, streamHermes } from '../src/index.ts';

const key = 'test-key';
const base = 'https://pyth.example/hermes';

// A well-formed Hermes latest response for one feed.
const valid = (over: Record<string, unknown> = {}) => ({
  parsed: [
    {
      id: FEEDS['SOL/USD'].slice(2),
      price: {
        price: '11943000000',
        conf: '1583468',
        expo: -8,
        publish_time: 1_791_036_095,
        ...over,
      },
    },
  ],
  binary: { encoding: 'base64', data: [btoa('PNAU')] },
});

const from = (body: unknown) =>
  hermesLatest({ baseUrl: base, apiKey: key, fetch: async () => Response.json(body) }, [
    FEEDS['SOL/USD'],
  ]);

describe('live Hermes parsing (PROTOCOL.md §8)', () => {
  it('parses a well-formed update', async () => {
    const { ticks, data } = await from(valid());
    expect(ticks[0]).toEqual({
      feedId: FEEDS['SOL/USD'],
      price: 11_943_000_000n,
      conf: 1_583_468n,
      expo: -8,
      publishTime: 1_791_036_095,
    });
    expect(data).toEqual([btoa('PNAU')]);
  });

  it.each([
    ['missing parsed', {}],
    ['non-array parsed', { parsed: 'nope' }],
    ['missing price', { parsed: [{ id: FEEDS['SOL/USD'].slice(2) }] }],
    ['price not a decimal string', valid({ price: 'abc' })],
    ['negative price', valid({ price: '-1' })],
    ['zero price', valid({ price: '0' })],
    ['conf not a string', valid({ conf: 5 })],
    ['negative conf', valid({ conf: '-1' })],
    ['expo not an integer', valid({ expo: -8.5 })],
    ['expo out of i32', valid({ expo: 2_147_483_648 })],
    ['publish_time not an integer', valid({ publish_time: 1.5 })],
    ['publish_time unsafe', valid({ publish_time: Number.MAX_SAFE_INTEGER + 1 })],
    ['unknown feed', { ...valid(), parsed: [{ ...valid().parsed[0], id: 'ab'.repeat(32) }] }],
  ])('rejects a malformed live update: %s', async (_name, body) => {
    await expect(from(body)).rejects.toThrow();
  });

  it('rejects malformed fields on the stream path too', async () => {
    const sse = `data: ${JSON.stringify(valid({ price: 'oops' }))}\n\ndata: ${JSON.stringify(valid())}\n\n`;
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(sse));
        controller.close();
      },
    });
    const errors: string[] = [];
    const ticks: { price: bigint }[] = [];
    const abort = new AbortController();
    const done = streamHermes(
      { baseUrl: base, apiKey: key, fetch: async () => new Response(stream, { status: 200 }) },
      [FEEDS['SOL/USD']],
      (u) => ticks.push(...u.ticks),
      (e) => errors.push(e.message),
      abort.signal,
    );
    // The malformed first event is reported, not applied; the good event after it is delivered.
    await new Promise((r) => setTimeout(r, 50));
    abort.abort();
    await done;
    expect(errors.some((m) => /malformed/.test(m))).toBe(true);
    expect(ticks).toEqual([
      {
        feedId: FEEDS['SOL/USD'],
        price: 11_943_000_000n,
        conf: 1_583_468n,
        expo: -8,
        publishTime: 1_791_036_095,
      },
    ]);
  });
});
