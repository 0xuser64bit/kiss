// GET /api/positions?wallet=<base58>: the wallet's open Jupiter Perps positions on mainnet, with
// liquidation prices (packages/jupiter). Read-only; the mainnet RPC URL stays on the server.
import { fetchOpenPositions } from '@kiss/jupiter';
import { Connection, PublicKey } from '@solana/web3.js';
import type { PositionBody } from '@/lib/api-types';
import { logUpstreamError, MAINNET_RPC_URL } from '@/server/env';

const connection = new Connection(MAINNET_RPC_URL, 'confirmed');
const cache = new Map<string, { at: number; body: PositionBody }>();

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('wallet') ?? '';
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(raw);
  } catch {
    return Response.json(
      { error: 'bad_request', detail: 'wallet must be a base58 public key' },
      { status: 400 },
    );
  }
  const key = wallet.toBase58();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5_000) return Response.json(hit.body);
  try {
    const open = await fetchOpenPositions(connection, wallet);
    const body: PositionBody = {
      wallet: key,
      positions: open.map((p) => ({
        address: p.address.toBase58(),
        market: p.market,
        side: p.side,
        collateral: p.collateral,
        entry: p.position.price.toString(),
        sizeUsd: p.position.sizeUsd.toString(),
        collateralUsd: p.position.collateralUsd.toString(),
        liquidation: p.liquidationPrice.toString(),
        leverage: p.leverage,
        openTime: p.position.openTime,
      })),
    };
    if (cache.size > 5_000) cache.clear(); // ponytail: crude bound; an LRU if traffic grows
    cache.set(key, { at: Date.now(), body });
    return Response.json(body);
  } catch (e) {
    logUpstreamError('positions', e);
    return Response.json({ error: 'positions_unavailable' }, { status: 502 });
  }
}
