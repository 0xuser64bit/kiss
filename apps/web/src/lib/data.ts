'use client';

// Client data sources: the server's price and position routes, the makers, and chain reads.
import { fixedToNumber } from '@kiss/sdk';
import type { PositionBody, PriceBody } from './api-types';

export type Market = 'SOL' | 'BTC';
export const MARKETS: readonly Market[] = ['SOL', 'BTC'];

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
  return { SOL: read('SOL/USD'), BTC: read('BTC/USD') };
}

export type Position = PositionBody['positions'][number];

export async function loadPositions(wallet: string): Promise<Position[]> {
  const res = await fetch(`/api/positions?wallet=${encodeURIComponent(wallet)}`, {
    cache: 'no-store',
  });
  if (res.status === 429) throw new Error('Too many position reads right now; retrying shortly.');
  if (!res.ok) throw new Error('Could not read Jupiter positions from mainnet.');
  return ((await res.json()) as PositionBody).positions;
}

export interface MakerHealth {
  url: string;
  ok: boolean;
  name?: string;
  maker?: string;
  free?: string | null;
  priceAgeMs?: number | null;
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
