// A cover as a Solana Action (a Blink): the ticket's link terms (/cover?market=SOL&side=down&
// trigger=112.00&window=24h) read as an action any Blink client can render and sign, the cover
// bought from the makers' best signed quote in one transaction. See app/api/actions/cover.
import { touchProbability } from '@kiss/pricing';
import { fixedToNumber } from '@kiss/sdk';
import type { PriceBody } from '@/lib/api-types';
import { CLUSTER, READOUT_SIGMA } from '@/lib/config';
import type { Market } from '@/lib/data';
import { parseTerms, WINDOWS, type WindowKey } from '@/lib/terms';

/** CAIP-2 ids: Solana and the first 32 characters of the cluster's genesis hash. */
const BLOCKCHAIN_ID =
  CLUSTER === 'mainnet'
    ? 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'
    : 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';

/** Every Actions response carries these, the OPTIONS preflight included (Solana Actions spec). */
export const ACTION_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
  'access-control-allow-headers':
    'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids',
  'access-control-expose-headers': 'X-Action-Version, X-Blockchain-Ids',
  'x-action-version': '2.4',
  'x-blockchain-ids': BLOCKCHAIN_ID,
  'cache-control': 'no-store',
} as const;

export const actionJson = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: ACTION_HEADERS });

export interface BlinkCover {
  market: Market;
  direction: 'down' | 'up';
  /** Dollars, two decimals: the barrier at exponent −8 exactly. */
  trigger: string;
  windowKey: WindowKey;
  windowSecs: number;
  /** Decimal USDC, when the link names one. */
  payout?: string;
  spot: number;
  /** The model's chance of a touch in the window (σ from READOUT_SIGMA, no drift). */
  chance: number;
  sigma: number;
  /** The terms again, as the link's query, without the payout. */
  query: URLSearchParams;
}

/**
 * The cover a link describes, against the live price. Without a trigger it starts 5% from spot on
 * the side the link names, like the ticket's own default. A trigger the price has already crossed
 * can't be covered, and says so.
 */
export function blinkCover(
  params: URLSearchParams,
  prices: PriceBody,
): BlinkCover | { error: string } {
  const terms = parseTerms(Object.fromEntries(params));
  const market = terms.market ?? 'SOL';
  const direction = terms.direction ?? 'down';
  const windowKey = terms.windowKey ?? '24 h';
  const p = prices.prices[`${market}/USD`];
  if (!p) return { error: `No live ${market}/USD price right now; try again in a moment.` };
  const spot = fixedToNumber(BigInt(p.price), p.expo);
  const away = direction === 'down' ? 0.95 : 1.05;
  const cents = direction === 'down' ? Math.floor(spot * away * 100) : Math.ceil(spot * away * 100);
  const trigger = terms.trigger ?? (cents / 100).toFixed(2);
  const level = Number(trigger);
  if (direction === 'down' ? spot <= level : spot >= level) {
    return {
      error: `${market}/USD is at $${spot.toFixed(2)}: a trigger ${direction === 'down' ? 'below' : 'above'} spot is needed.`,
    };
  }
  const sigma = READOUT_SIGMA[market];
  const windowSecs = WINDOWS[windowKey];
  const query = new URLSearchParams({
    market,
    side: direction,
    trigger,
    window: windowKey.replace(' ', ''),
  });
  return {
    market,
    direction,
    trigger,
    windowKey,
    windowSecs,
    payout: terms.payout,
    spot,
    chance: touchProbability(spot, level, sigma, windowSecs, direction),
    sigma,
    query,
  };
}
