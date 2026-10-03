// GET /api/price: the latest Pyth SOL/USD, ETH/USD and BTC/USD (src/server/price.ts).
import { logUpstreamError } from '@/server/env';
import { latestPrices } from '@/server/price';

export async function GET() {
  try {
    return Response.json(await latestPrices(), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    logUpstreamError('price', e);
    return Response.json(
      { error: 'price_unavailable' },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    );
  }
}
