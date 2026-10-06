// GET /api/price: the latest Pyth SOL/USD, ETH/USD and BTC/USD (src/server/price.ts).
import { logUpstreamError, WEB_TRUST_PROXY } from '@/server/env';
import { latestPrices } from '@/server/price';
import { throttle } from '@/server/throttle';

// Cached for a second and shared in flight, but still an upstream read per miss: throttle it
// like the other keyed routes so a spray of clients can't burn the provider quota.
const upstream = throttle({
  perClient: { burst: 12, perSecond: 2 },
  global: { burst: 60, perSecond: 20 },
  maxInFlight: 8,
  trustProxy: WEB_TRUST_PROXY,
});

export async function GET(request: Request) {
  const release = upstream.acquire(request.headers);
  if (!release) {
    return Response.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'retry-after': '1', 'cache-control': 'no-store' } },
    );
  }
  try {
    return Response.json(await latestPrices(), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    logUpstreamError('price', e);
    return Response.json(
      { error: 'price_unavailable' },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    );
  } finally {
    release();
  }
}
