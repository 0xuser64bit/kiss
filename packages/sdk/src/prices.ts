// Pyth prices for makers, the keeper and the web app, from two sources:
// - the sponsored push-feed accounts on chain: keyless, `Full`, every ~5 s on mainnet;
// - Hermes, which needs `Authorization: Bearer <PYTH_API_KEY>` since 26 Aug 2026, streams every
//   ~400 ms and serves signed updates by timestamp (RESEARCH.md §2).
import type { Connection } from '@solana/web3.js';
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
    if (!info || !id) return;
    const u = decodePriceUpdate(info.data);
    if (u.verification.level !== 'full' || u.feedId !== id) return;
    ticks.set(id, {
      feedId: id,
      price: u.price,
      conf: u.conf,
      expo: u.expo,
      publishTime: u.publishTime,
    });
  });
  return ticks;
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

interface HermesParsed {
  id: string;
  price: { price: string; conf: string; expo: number; publish_time: number };
}

function parseHermes(body: unknown): HermesUpdate {
  const b = body as { binary?: { data?: string[] }; parsed?: HermesParsed[] };
  return {
    ticks: (b.parsed ?? []).map((p) => ({
      feedId: normalizeFeedId(p.id),
      price: BigInt(p.price.price),
      conf: BigInt(p.price.conf),
      expo: p.price.expo,
      publishTime: p.price.publish_time,
    })),
    data: b.binary?.data ?? [],
  };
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
  return parseHermes(await res.json());
}

export const hermesLatest = (h: Hermes, feedIds: readonly string[]) =>
  hermesGet(h, '/v2/updates/price/latest', feedIds);

/** The first update with `publish_time ≥ unixSeconds`, signed, for historical proofs. */
export const hermesAt = (h: Hermes, feedIds: readonly string[], unixSeconds: number) =>
  hermesGet(h, `/v2/updates/price/${Math.floor(unixSeconds)}`, feedIds);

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
          if (data) onUpdate(parseHermes(JSON.parse(data)));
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
