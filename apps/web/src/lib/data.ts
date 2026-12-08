'use client';

// Client data sources: the server's price and position routes, the makers, and chain reads.
import { feedSymbol, fixedToNumber } from '@kiss/sdk';
import type { PositionBody, PriceBody } from './api-types';

/** The markets Jupiter Perps trades, each a Pyth feed Kiss covers. */
export type Market = 'SOL' | 'ETH' | 'BTC';
export const MARKETS: readonly Market[] = ['SOL', 'ETH', 'BTC'];

/** The market of a cover's feed, or undefined when the feed isn't one Kiss covers. */
export function marketOf(feedId: string): Market | undefined {
  const symbol = feedSymbol(feedId);
  if (!symbol) return undefined;
  const market = symbol.slice(0, 3) as Market;
  return MARKETS.includes(market) ? market : undefined;
}

export interface Spot {
  price: number;
  conf: number;
  publishTime: number;
  source: PriceBody['source'];
}

export async function loadPrices(): Promise<Record<Market, Spot | undefined>> {
  const res = await fetch('/api/price', { cache: 'no-store' });
  if (!res.ok) throw new Error('The price service is unavailable.');
  const body = (await res.json()) as PriceBody;
  const read = (symbol: string): Spot | undefined => {
    const p = body.prices[symbol];
    return p
      ? {
          price: fixedToNumber(BigInt(p.price), p.expo),
          conf: fixedToNumber(BigInt(p.conf), p.expo),
          publishTime: p.publishTime,
          source: body.source,
        }
      : undefined;
  };
  return { SOL: read('SOL/USD'), ETH: read('ETH/USD'), BTC: read('BTC/USD') };
}

export type Position = PositionBody['positions'][number];

/** The read's result: the positions, and any venue whose read failed (its positions absent). */
export interface PositionsRead {
  positions: Position[];
  degraded: string[];
}

export async function loadPositions(wallet: string, hyperliquid?: string): Promise<PositionsRead> {
  const query = new URLSearchParams({ wallet });
  if (hyperliquid) query.set('hl', hyperliquid);
  const res = await fetch(`/api/positions?${query.toString()}`, {
    cache: 'no-store',
  });
  if (res.status === 429) throw new Error('Too many position reads right now; retrying shortly.');
  if (!res.ok) throw new Error('Could not read perp positions from mainnet.');
  const body = (await res.json()) as PositionBody;
  return { positions: body.positions, degraded: body.degraded ?? [] };
}

export interface MakerHealth {
  url: string;
  ok: boolean;
  name?: string;
  maker?: string;
  free?: string | null;
  priceAgeMs?: number | null;
  /** Feeds whose price is older than the maker's limit (PROTOCOL.md §8); a current maker names the
   * market it cannot quote, so the UI gates that market rather than the whole maker. */
  staleFeeds?: string[];
  priceSource?: string;
  error?: string;
}

export async function loadMakerHealth(urls: readonly string[]): Promise<MakerHealth[]> {
  return Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(`${url}/health`, {
          signal: AbortSignal.timeout(3_000),
          cache: 'no-store',
        });
        const body = (await res.json()) as Omit<MakerHealth, 'url'>;
        return { ...body, url, ok: res.ok && body.ok === true };
      } catch {
        return { url, ok: false, error: 'unreachable' };
      }
    }),
  );
}
