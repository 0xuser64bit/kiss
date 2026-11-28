// The cover ticket's terms as they arrive in a link (/cover?market=SOL&side=down&trigger=107.40&
// window=24h&payout=100), so the landing page and shared links open the ticket filled in. Only
// well-formed values pass; anything else falls back to the ticket's defaults.
import type { Market } from './data';

export const WINDOWS = {
  '10 m': 600,
  '1 h': 3_600,
  '24 h': 86_400,
  '3 d': 259_200,
  '7 d': 604_800,
} as const;
export type WindowKey = keyof typeof WINDOWS;

export interface Terms {
  market?: Market;
  direction?: 'down' | 'up';
  trigger?: string;
  windowKey?: WindowKey;
  payout?: string;
  /** A wallet whose Jupiter positions to read instead of the connected one's. */
  wallet?: string;
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim();

/** Whether a link chose ticket terms, rather than only a wallet to read positions for. */
export function choseTerms(terms: Terms): boolean {
  return (
    terms.market !== undefined ||
    terms.direction !== undefined ||
    terms.trigger !== undefined ||
    terms.windowKey !== undefined ||
    terms.payout !== undefined
  );
}

export function parseTerms(query: Record<string, string | string[] | undefined>): Terms {
  const terms: Terms = {};
  const market = one(query.market)?.toUpperCase();
  if (market === 'SOL' || market === 'ETH' || market === 'BTC') terms.market = market;
  const side = one(query.side);
  if (side === 'down' || side === 'up') terms.direction = side;
  const trigger = one(query.trigger);
  if (trigger && /^\d{1,9}(\.\d{1,2})?$/.test(trigger) && Number(trigger) > 0)
    terms.trigger = trigger;
  const windowKey = one(query.window)?.replace(/^(\d+)\s*([mhd])$/, '$1 $2');
  if (windowKey && windowKey in WINDOWS) terms.windowKey = windowKey as WindowKey;
  const payout = one(query.payout);
  if (payout && /^\d{1,9}(\.\d{1,6})?$/.test(payout)) terms.payout = payout;
  const wallet = one(query.wallet);
  if (wallet && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) terms.wallet = wallet;
  return terms;
}
