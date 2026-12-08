// The maker's prices (PROTOCOL.md §8): Hermes as the primary when a Pyth API key is configured,
// with the keyless mainnet push feeds always running beside it as the fallback. The newer tick
// per feed wins, so a dead or refused Hermes stream degrades prices to the push feed's age
// (a few seconds for SOL/USD and BTC/USD, ~255 s for ETH/USD, RESEARCH.md §1) instead of
// stopping quotes; /health reports the degradation through hermesAgeMs.
import {
  type Hermes,
  type PriceTick,
  readPushFeeds,
  streamHermes,
  watchPushFeeds,
} from '@kiss/sdk';
import type { Logger } from '@kiss/sdk/node';
import type { Connection } from '@solana/web3.js';

export interface PriceSourceOpts {
  feeds: readonly string[];
  /** The primary stream, when a Pyth API key is configured. */
  hermes?: Hermes;
  /** The push-feed accounts' RPC (mainnet), and the fallback poll interval. */
  push: { connection: Connection; pollMs: number };
  /** Sees every accepted tick, whatever its source (the EWMA tracker). */
  observe?: (tick: PriceTick) => void;
  log: Logger;
  now?: () => number;
  /** Injection seams for tests. */
  stream?: typeof streamHermes;
  watch?: typeof watchPushFeeds;
  read?: typeof readPushFeeds;
}

export interface PriceSource {
  /** The latest tick for a feed, whichever source is newer. */
  price: (feedId: string) => PriceTick | undefined;
  /**
   * The age of the last Hermes update in ms: null before the first one, undefined when this
   * maker runs keyless. Sits in /health as hermesAgeMs.
   */
  hermesAgeMs: () => number | null | undefined;
  /** One push-feed poll; the caller schedules it (never rejects). */
  pollPush: () => Promise<void>;
  stop: () => void;
}

export function createPriceSource(o: PriceSourceOpts): PriceSource {
  const now = o.now ?? (() => Date.now());
  const latest = new Map<string, PriceTick>();
  let lastHermesAt: number | undefined;

  const ingest = (tick: PriceTick) => {
    const previous = latest.get(tick.feedId);
    if (previous && previous.publishTime > tick.publishTime) return;
    latest.set(tick.feedId, tick);
    o.observe?.(tick);
  };

  const abort = new AbortController();
  if (o.hermes) {
    void (o.stream ?? streamHermes)(
      o.hermes,
      o.feeds,
      (update) => {
        lastHermesAt = now();
        for (const tick of update.ticks) ingest(tick);
      },
      (e) => o.log.warn('hermes', { message: e.message }),
      abort.signal,
    );
  }

  // The push feeds always run: alone when keyless, or as the fallback beside Hermes. A
  // subscription hears each update as the cluster confirms it; the poll covers a dropped socket.
  const unwatch = (o.watch ?? watchPushFeeds)(o.push.connection, o.feeds, ingest);

  const pollPush = async () => {
    try {
      for (const tick of (await (o.read ?? readPushFeeds)(o.push.connection, o.feeds)).values())
        ingest(tick);
    } catch (e) {
      o.log.warn('push_feed', { message: (e as Error).message });
    }
  };

  return {
    price: (feedId) => latest.get(feedId),
    hermesAgeMs: () =>
      o.hermes ? (lastHermesAt === undefined ? null : now() - lastHermesAt) : undefined,
    pollPush,
    stop: () => {
      abort.abort();
      unwatch();
    },
  };
}
