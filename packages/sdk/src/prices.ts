// Pyth prices for makers, the keeper and the web app, from two sources:
// - the sponsored push-feed accounts on chain: keyless, `Full`; a few seconds on mainnet for
//   SOL/USD and BTC/USD, ~255 s for ETH/USD (RESEARCH.md §1);
// - Hermes, which needs `Authorization: Bearer <PYTH_API_KEY>` since 26 Aug 2026, streams every
//   ~400 ms and serves signed updates by timestamp (RESEARCH.md §1).
import type { Connection } from '@solana/web3.js';
import { fromBase64, toBase64 } from './bytes.ts';
import { decodePriceUpdate, pushFeedAddress, type ReceiverFlavour } from './pyth.ts';
import { normalizeFeedId } from './quote.ts';

/** One Pyth aggregate price. `publishTime` is unix seconds. */
export interface PriceTick {
  feedId: string;
  price: bigint;
  conf: bigint;
  expo: number;
  publishTime: number;
}

/** A push-feed account's price, if it is a fully verified update of `feedId` (normalized). */
export function pushFeedTick(data: Uint8Array, feedId: string): PriceTick | undefined {
  const u = decodePriceUpdate(data);
  if (u.verification.level !== 'full' || u.feedId !== feedId) return undefined;
  return { feedId, price: u.price, conf: u.conf, expo: u.expo, publishTime: u.publishTime };
}

/** The latest push-feed update for each feed, in one `getMultipleAccounts`. Fully verified only. */
export async function readPushFeeds(
  connection: Connection,
  feedIds: readonly string[],
  flavour?: ReceiverFlavour,
): Promise<Map<string, PriceTick>> {
  const ids = feedIds.map(normalizeFeedId);
  const infos = await connection.getMultipleAccountsInfo(
    ids.map((id) => pushFeedAddress(id, flavour)),
  );
  const ticks = new Map<string, PriceTick>();
  infos.forEach((info, i) => {
    const id = ids[i];
    const tick = info && id ? pushFeedTick(info.data, id) : undefined;
    if (tick) ticks.set(tick.feedId, tick);
  });
  return ticks;
}

/**
 * Calls `onTick` with every fully verified update the push feeds take, as the cluster confirms it:
 * no polling. Returns the unsubscribe. Websockets can drop silently, so keep a slow poll beside it.
 */
export function watchPushFeeds(
  connection: Connection,
  feedIds: readonly string[],
  onTick: (tick: PriceTick) => void,
  flavour?: ReceiverFlavour,
): () => void {
  const ids = feedIds.map(normalizeFeedId);
  const subscriptions = ids.map((id) =>
    connection.onAccountChange(
      pushFeedAddress(id, flavour),
      (info) => {
        const tick = pushFeedTick(info.data, id);
        if (tick) onTick(tick);
      },
      { commitment: 'confirmed' },
    ),
  );
  return () => {
    for (const s of subscriptions) void connection.removeAccountChangeListener(s);
  };
}

export interface Hermes {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
}

/** A Hermes update: the parsed prices, and the signed bytes (base64) to post on Solana. */
export interface HermesUpdate {
  ticks: PriceTick[];
  data: string[];
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/**
 * One `parsed` entry's price as a domain-checked tick, or throw. Both the live path and the history
 * path feed decisions (the maker prices on a tick, the keeper proves with it), so both must fail
 * closed on the same shape: a hostile or broken upstream cannot smuggle a zero/negative price, an
 * out-of-i32 exponent or a non-integer publish time into a quote or a proof (SECURITY.md S36).
 */
function parsedTick(entry: unknown, want?: ReadonlySet<string>): PriceTick {
  const p = record(entry);
  const price = record(p?.price);
  if (
    typeof p?.id !== 'string' ||
    typeof price?.price !== 'string' ||
    !/^[1-9]\d{0,18}$/.test(price.price) ||
    typeof price.conf !== 'string' ||
    !/^(0|[1-9]\d{0,19})$/.test(price.conf) ||
    typeof price.expo !== 'number' ||
    !Number.isInteger(price.expo) ||
    price.expo < -(2 ** 31) ||
    price.expo >= 2 ** 31 ||
    typeof price.publish_time !== 'number' ||
    !Number.isSafeInteger(price.publish_time)
  )
    throw new Error('malformed update');
  const feedId = normalizeFeedId(p.id);
  if (want && !want.has(feedId)) throw new Error('malformed update');
  return {
    feedId,
    price: BigInt(price.price),
    conf: BigInt(price.conf),
    expo: price.expo,
    publishTime: price.publish_time,
  };
}

function parseHermes(body: unknown, want?: ReadonlySet<string>): HermesUpdate {
  const b = record(body);
  if (!Array.isArray(b?.parsed)) throw new Error('Hermes: malformed update');
  const ticks = b.parsed.map((entry) => {
    try {
      return parsedTick(entry, want);
    } catch {
      throw new Error('Hermes: malformed update');
    }
  });
  const rawData = record(b.binary)?.data;
  const data = Array.isArray(rawData)
    ? rawData.map((d) => {
        if (typeof d !== 'string') throw new Error('Hermes: malformed binary');
        return d;
      })
    : [];
  return { ticks, data };
}

/** History can retire unchecked time, so missing/invalid fields must fail closed, not become []. */
function parseHistory(body: unknown, feedIds: ReadonlySet<string>): HermesUpdate {
  const invalid = () => new Error('Benchmarks: malformed update');
  const b = record(body);
  const binary = record(b?.binary);
  if (
    !Array.isArray(b?.parsed) ||
    b.parsed.length === 0 ||
    binary?.encoding !== 'base64' ||
    !Array.isArray(binary.data) ||
    binary.data.length === 0
  )
    throw invalid();
  const data = binary.data.map((text: unknown) => {
    if (typeof text !== 'string' || text.length === 0) throw invalid();
    const bytes = fromBase64(text);
    if (bytes.length === 0 || toBase64(bytes) !== text) throw invalid();
    return text;
  });
  const seen = new Map<string, PriceTick>();
  const ticks: PriceTick[] = [];
  for (const entry of b.parsed) {
    let tick: PriceTick;
    try {
      tick = parsedTick(entry, feedIds);
    } catch {
      throw invalid();
    }
    // The signed i64 price and u64 conf must fit the receiver's field widths.
    if (tick.price >= 2n ** 63n || tick.conf >= 2n ** 64n) throw invalid();
    // Benchmarks sometimes repeats a feed within one entry, always with identical terms (measured
    // 8 Dec 2026: both `parsed` and the accumulator carry the same update twice). One feed, one
    // tick. A repeat with different terms is a revision the keeper cannot disambiguate: fail closed.
    const previous = seen.get(tick.feedId);
    if (previous) {
      if (
        previous.price !== tick.price ||
        previous.conf !== tick.conf ||
        previous.expo !== tick.expo ||
        previous.publishTime !== tick.publishTime
      )
        throw invalid();
      continue;
    }
    seen.set(tick.feedId, tick);
    ticks.push(tick);
  }
  if (seen.size !== feedIds.size) throw invalid();
  return { ticks, data };
}

function hermesUrl(h: Hermes, path: string, feedIds: readonly string[]): string {
  const url = new URL(`${h.baseUrl.replace(/\/$/, '')}${path}`);
  for (const id of feedIds) url.searchParams.append('ids[]', normalizeFeedId(id));
  url.searchParams.set('parsed', 'true');
  url.searchParams.set('encoding', 'base64');
  return url.toString();
}

async function hermesGet(
  h: Hermes,
  path: string,
  feedIds: readonly string[],
): Promise<HermesUpdate> {
  const res = await (h.fetch ?? fetch)(hermesUrl(h, path, feedIds), {
    headers: { authorization: `Bearer ${h.apiKey}`, accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Hermes ${path}: HTTP ${res.status}`);
  return parseHermes(await res.json(), new Set(feedIds.map(normalizeFeedId)));
}

export const hermesLatest = (h: Hermes, feedIds: readonly string[]) =>
  hermesGet(h, '/v2/updates/price/latest', feedIds);

/** The first update with `publish_time ≥ unixSeconds`, signed, for historical proofs. */
export const hermesAt = (h: Hermes, feedIds: readonly string[], unixSeconds: number) =>
  hermesGet(h, `/v2/updates/price/${Math.floor(unixSeconds)}`, feedIds);

/** Pyth Benchmarks: the same API key as Hermes, another host (RESEARCH.md §1). */
export const BENCHMARKS_URL = 'https://benchmarks.pyth.network';

/**
 * Every signed update Pyth published for `feedIds` from `from` for `seconds` (at most 60), about
 * one per second, oldest first: Benchmarks' `/v1/updates/price/{from}/{seconds}`. Each one posts
 * like a Hermes update, so a touch nobody saw live can still be proven (PROTOCOL.md §9, sweep).
 */
export async function benchmarksRange(
  b: Hermes,
  feedIds: readonly string[],
  from: number,
  seconds: number,
): Promise<HermesUpdate[]> {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) {
    throw new RangeError(`seconds must be 1 to 60: ${seconds}`);
  }
  const url = new URL(
    `${b.baseUrl.replace(/\/$/, '')}/v1/updates/price/${Math.floor(from)}/${seconds}`,
  );
  for (const id of feedIds) url.searchParams.append('ids', normalizeFeedId(id));
  url.searchParams.set('parsed', 'true');
  url.searchParams.set('encoding', 'base64');
  const res = await (b.fetch ?? fetch)(url.toString(), {
    headers: { authorization: `Bearer ${b.apiKey}`, accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Benchmarks: HTTP ${res.status}`);
  const body: unknown = await res.json();
  if (!Array.isArray(body) || body.length === 0)
    throw new Error('Benchmarks: expected a nonempty list of updates');
  const ids = new Set(feedIds.map(normalizeFeedId));
  const updates = body.map((entry: unknown) => parseHistory(entry, ids));
  const at = (u: HermesUpdate) => u.ticks[0]?.publishTime ?? 0;
  return updates.sort((x, y) => at(x) - at(y));
}

/**
 * Streams Hermes updates (server-sent events) until `signal` aborts, reconnecting with backoff.
 * Every update reaches `onUpdate`; connection problems reach `onError`.
 */
export async function streamHermes(
  h: Hermes,
  feedIds: readonly string[],
  onUpdate: (update: HermesUpdate) => void,
  onError: (error: Error) => void,
  signal: AbortSignal,
): Promise<void> {
  const want = new Set(feedIds.map(normalizeFeedId));
  let backoff = 500;
  while (!signal.aborted) {
    try {
      const res = await (h.fetch ?? fetch)(hermesUrl(h, '/v2/updates/price/stream', feedIds), {
        headers: { authorization: `Bearer ${h.apiKey}`, accept: 'text/event-stream' },
        signal,
      });
      if (!res.ok || !res.body) throw new Error(`Hermes stream: HTTP ${res.status}`);
      backoff = 500;
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        let end = buffer.indexOf('\n\n');
        while (end !== -1) {
          const event = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = event
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim())
            .join('');
          if (data) {
            // A single malformed event must not tear down the stream: skip it, keep reading.
            try {
              onUpdate(parseHermes(JSON.parse(data), want));
            } catch (e) {
              onError(e as Error);
            }
          }
          end = buffer.indexOf('\n\n');
        }
      }
      throw new Error('Hermes stream ended');
    } catch (e) {
      if (signal.aborted) return;
      onError(e as Error);
      await new Promise((r) => setTimeout(r, backoff));
      backoff = Math.min(backoff * 2, 30_000);
    }
  }
}
