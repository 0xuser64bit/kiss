// The maker's price sources (PROTOCOL.md §8): Hermes as the primary, the keyless push feeds as
// the fallback. The failure these tests pin: a Hermes stream that never answers must not stop
// the maker quoting.
import { FEEDS, type HermesUpdate, type PriceTick } from '@kiss/sdk';
import { logger } from '@kiss/sdk/node';
import type { Connection } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { createPriceSource, type PriceSourceOpts } from '../src/price-source.ts';

const SOL = FEEDS['SOL/USD'];
const silent = { ...logger('test'), info() {}, warn() {}, error() {} };

function tick(publishTime: number, price = 20_000_000_000n): PriceTick {
  return { feedId: SOL, price, conf: 2_000_000n, expo: -8, publishTime };
}

interface Harness {
  source: ReturnType<typeof createPriceSource>;
  /** Pushes one update through the fake Hermes stream. */
  hermes: (update: HermesUpdate) => void;
  /** Sets what the next push-feed poll returns. */
  setPush: (ticks: PriceTick[]) => void;
  /** Pushes one tick through the fake push-feed subscription. */
  pushTick: (t: PriceTick) => void;
  advance: (ms: number) => void;
  observed: PriceTick[];
  unwatched: boolean;
  hermesSignal: () => AbortSignal | undefined;
}

function make(over: Partial<PriceSourceOpts> = {}): Harness {
  let hermesUpdate: ((update: HermesUpdate) => void) | undefined;
  let hermesSignal: AbortSignal | undefined;
  let pushed: PriceTick[] = [];
  let pushWatcher: ((t: PriceTick) => void) | undefined;
  let unwatched = false;
  let nowMs = 1_000_000;
  const observed: PriceTick[] = [];
  const source = createPriceSource({
    feeds: [SOL],
    hermes: { baseUrl: 'https://hermes.test', apiKey: 'k' },
    push: { connection: {} as unknown as Connection, pollMs: 1_000 },
    log: silent,
    now: () => nowMs,
    observe: (t) => observed.push(t),
    stream: (_h, _ids, onUpdate, _onError, signal) => {
      hermesUpdate = onUpdate;
      hermesSignal = signal;
      return new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
    },
    watch: (_connection, _ids, onTick) => {
      pushWatcher = onTick;
      return () => {
        unwatched = true;
      };
    },
    read: async () => new Map(pushed.map((t) => [t.feedId, t])),
    ...over,
  });
  return {
    source,
    hermes: (update) => hermesUpdate?.(update),
    setPush: (ticks) => {
      pushed = ticks;
    },
    pushTick: (t) => pushWatcher?.(t),
    advance: (ms) => {
      nowMs += ms;
    },
    observed,
    get unwatched() {
      return unwatched;
    },
    hermesSignal: () => hermesSignal,
  };
}

const update = (t: PriceTick): HermesUpdate => ({ ticks: [t], data: [] });

describe('the maker price source (PROTOCOL.md §8)', () => {
  it('quotes from the push feeds when Hermes never answers', async () => {
    const h = make();
    h.setPush([tick(1_000)]);
    await h.source.pollPush();
    expect(h.source.price(SOL)).toEqual(tick(1_000));
    expect(h.source.hermesAgeMs()).toBeNull();
  });

  it('reports the age of the last Hermes update', async () => {
    const h = make();
    h.hermes(update(tick(1_000)));
    expect(h.source.hermesAgeMs()).toBe(0);
    h.advance(5_000);
    expect(h.source.hermesAgeMs()).toBe(5_000);
  });

  it('keeps the newer tick, whichever source delivered it', async () => {
    const h = make();
    h.hermes(update(tick(1_000)));
    h.setPush([tick(997)]);
    await h.source.pollPush();
    expect(h.source.price(SOL)?.publishTime).toBe(1_000);
    // Hermes dies; the push feeds move past it.
    h.setPush([tick(1_004)]);
    await h.source.pollPush();
    expect(h.source.price(SOL)?.publishTime).toBe(1_004);
    expect(h.source.hermesAgeMs()).toBe(0);
  });

  it('ignores a tick older than the one it holds', async () => {
    const h = make();
    h.hermes(update(tick(1_000)));
    h.setPush([tick(997)]);
    await h.source.pollPush();
    expect(h.observed).toEqual([tick(1_000)]);
  });

  it('observes every accepted tick once, whatever the source', async () => {
    const h = make();
    h.pushTick(tick(1_000));
    h.hermes(update(tick(1_002)));
    h.setPush([tick(1_004)]);
    await h.source.pollPush();
    expect(h.observed.map((t) => t.publishTime)).toEqual([1_000, 1_002, 1_004]);
  });

  it('survives a failed push poll and quotes from the next one', async () => {
    let fail = true;
    const h = make({
      read: async () => {
        if (fail) throw new Error('RPC down');
        return new Map([[SOL, tick(1_000)]]);
      },
    });
    await h.source.pollPush();
    fail = false;
    await h.source.pollPush();
    expect(h.source.price(SOL)).toEqual(tick(1_000));
  });

  it('stop aborts the Hermes stream and unwatches the push feeds', async () => {
    const h = make();
    h.source.stop();
    expect(h.unwatched).toBe(true);
    expect(h.hermesSignal()?.aborted).toBe(true);
  });

  it('reports no hermesAgeMs when the maker runs keyless', () => {
    const h = make({ hermes: undefined });
    h.pushTick(tick(1_000));
    expect(h.source.price(SOL)).toEqual(tick(1_000));
    expect(h.source.hermesAgeMs()).toBeUndefined();
  });
});
