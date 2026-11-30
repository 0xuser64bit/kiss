// GET /api/positions?wallet=<base58>: the wallet's open perp positions on mainnet — Jupiter's and
// Phoenix's — with liquidation prices (packages/jupiter, packages/phoenix). Read-only; the
// mainnet RPC URL stays on the server. A venue whose read fails is reported in `degraded`, its
// positions absent rather than silently none.
import { fetchOpenPositions } from '@kiss/jupiter';
import { readPhoenixPositions } from '@kiss/phoenix';
import { Connection, PublicKey } from '@solana/web3.js';
import type { PositionBody } from '@/lib/api-types';
import { type HlState, isHyperliquidAddress, parseHyperliquidState } from '@/lib/hyperliquid';
import { logUpstreamError, MAINNET_RPC_URL, WEB_TRUST_PROXY } from '@/server/env';
import { throttle } from '@/server/throttle';

const connection = new Connection(MAINNET_RPC_URL, 'confirmed');
const cache = new Map<string, { at: number; body: PositionBody }>();
// One wallet polls every 30 s and hits the 5 s cache in between; a spray of wallets can't. A
// read costs Jupiter two account fetches and Phoenix, when the wallet trades there, a handful of
// Hawkeye simulations, all inside one acquire.
const upstream = throttle({
  perClient: { burst: 6, perSecond: 0.2 },
  global: { burst: 30, perSecond: 5 },
  maxInFlight: 8,
  trustProxy: WEB_TRUST_PROXY,
});

/** USD to the positions API's 6-decimal strings. */
const usdcString = (usd: number) => Math.round(usd * 1e6).toString();

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const raw = params.get('wallet') ?? '';
  const hl = params.get('hl')?.trim() ?? '';
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(raw);
  } catch {
    return Response.json(
      { error: 'bad_request', detail: 'wallet must be a base58 public key' },
      { status: 400 },
    );
  }
  if (hl && !isHyperliquidAddress(hl))
    return Response.json(
      { error: 'bad_request', detail: 'hl must be a 20-byte hex Hyperliquid address' },
      { status: 400 },
    );
  const key = `${wallet.toBase58()}:${hl.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5_000) return Response.json(hit.body);
  const release = upstream.acquire(request.headers);
  if (!release) {
    return Response.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'retry-after': '5' } },
    );
  }
  try {
    // Jupiter is the primary venue: its failure is the route's failure.
    const open = await fetchOpenPositions(connection, wallet);
    const positions: PositionBody['positions'] = open.map((p) => ({
      address: p.address.toBase58(),
      venue: 'jupiter',
      market: p.market,
      side: p.side,
      collateral: p.collateral,
      entry: p.position.price.toString(),
      sizeUsd: p.position.sizeUsd.toString(),
      collateralUsd: p.position.collateralUsd.toString(),
      liquidation: p.liquidationPrice.toString(),
      leverage: p.leverage,
      openTime: p.position.openTime,
    }));
    const degraded: string[] = [];
    try {
      const phoenix = await readPhoenixPositions(connection, wallet);
      for (const p of phoenix) {
        positions.push({
          address: p.address.toBase58(),
          venue: 'phoenix',
          market: p.symbol,
          side: p.side,
          collateral: '',
          entry: p.entryUsd !== null ? usdcString(p.entryUsd) : '0',
          sizeUsd: usdcString(Math.abs(p.positionValueUsd)),
          collateralUsd: usdcString(p.effectiveCollateralUsd),
          liquidation: p.liquidationUsd !== null ? usdcString(p.liquidationUsd) : null,
          leverage: null,
          size: Math.abs(p.sizeUnits).toFixed(
            // 0.03 SOL is exact at the venue's own lot decimals; don't invent more.
            { SOL: 2, ETH: 3, BTC: 4 }[p.symbol] ?? 2,
          ),
          liquidationStatus: p.liquidationStatus,
          openTime: 0,
        });
      }
    } catch (e) {
      logUpstreamError('phoenix positions', e);
      degraded.push('phoenix');
    }
    if (hl) {
      try {
        const res = await fetch('https://api.hyperliquid.xyz/info', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'clearinghouseState', user: hl }),
          signal: AbortSignal.timeout(5_000),
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(`Hyperliquid HTTP ${res.status}`);
        positions.push(...parseHyperliquidState(hl, (await res.json()) as HlState));
      } catch (e) {
        logUpstreamError('hyperliquid positions', e);
        degraded.push('hyperliquid');
      }
    }
    const body: PositionBody = {
      wallet: wallet.toBase58(),
      positions,
      ...(degraded.length ? { degraded } : {}),
    };
    if (cache.size > 5_000) cache.clear(); // ponytail: crude bound; an LRU if traffic grows
    cache.set(key, { at: Date.now(), body });
    return Response.json(body);
  } catch (e) {
    logUpstreamError('positions', e);
    return Response.json({ error: 'positions_unavailable' }, { status: 502 });
  } finally {
    release();
  }
}
