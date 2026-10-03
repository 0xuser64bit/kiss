// GET /api/price: the latest Pyth SOL/USD, ETH/USD and BTC/USD, from Hermes when the server holds an API key,
// otherwise (or when Hermes refuses) from the keyless mainnet push feeds. Cached for a second so
// many viewers cost one read.
import { FEEDS, hermesLatest, type PriceTick, readPushFeeds } from '@kiss/sdk';
import { Connection } from '@solana/web3.js';
import type { PriceBody } from '@/lib/api-types';
import { logUpstreamError, PRICE_RPC_URL, PYTH_API_KEY, PYTH_HERMES_URL } from '@/server/env';

const connection = new Connection(PRICE_RPC_URL, 'confirmed');
let cached: { at: number; body: PriceBody } | undefined;
let inflight: Promise<PriceBody> | undefined;

async function load(): Promise<PriceBody> {
  const ids = Object.values(FEEDS);
  let ticks: PriceTick[] | undefined;
  let source: PriceBody['source'] = 'hermes';
  if (PYTH_API_KEY) {
    // Hermes allows 10 requests per 10 s per IP, and a serverless host shares its IPs: when it
    // refuses, the keyless push feeds still give every page a live price.
    ticks = await hermesLatest({ baseUrl: PYTH_HERMES_URL, apiKey: PYTH_API_KEY }, ids)
      .then((r) => r.ticks)
      .catch((e: unknown) => {
        logUpstreamError('price.hermes', e);
        return undefined;
      });
  }
  if (!ticks) {
    ticks = [...(await readPushFeeds(connection, ids)).values()];
    source = 'push-feed';
  }
  const prices: PriceBody['prices'] = {};
  for (const [symbol, id] of Object.entries(FEEDS)) {
    const t = ticks.find((x) => x.feedId === id);
    if (t) {
      prices[symbol] = {
        feedId: id,
        price: t.price.toString(),
        conf: t.conf.toString(),
        expo: t.expo,
        publishTime: t.publishTime,
      };
    }
  }
  return { source, prices };
}

export async function GET() {
  if (cached && Date.now() - cached.at < 1_000) {
    return Response.json(cached.body, { headers: { 'cache-control': 'no-store' } });
  }
  try {
    inflight ??= load().finally(() => {
      inflight = undefined;
    });
    const body = await inflight;
    cached = { at: Date.now(), body };
    return Response.json(body, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    logUpstreamError('price', e);
    return Response.json(
      { error: 'price_unavailable' },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    );
  }
}
