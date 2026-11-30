// The public risk report: one row per coverable perp position. Pure so a shared link, the page and
// the social card all read the same numbers from the same model.
import { type Direction, touchProbability, triggerFor } from '@kiss/pricing';
import { WINDOWS, type WindowKey } from './terms.ts';

export type RiskMarket = 'SOL' | 'ETH' | 'BTC';
const WINDOW_KEYS: readonly WindowKey[] = ['1 h', '24 h', '3 d', '7 d'];

export interface RiskPosition {
  address: string;
  venue?: string;
  market: RiskMarket;
  side: 'long' | 'short';
  /** USD with six decimals, as the positions API returns it. */
  liquidation: string | null;
}

export interface RiskRow {
  address: string;
  venue: string;
  market: RiskMarket;
  side: 'long' | 'short';
  liquidation: number;
  trigger: number;
  direction: Direction;
  distancePct: number;
  /** The venue's liquidation is already at or beyond spot; the cover would pay at once. */
  crossed: boolean;
  chances: Record<WindowKey, number>;
  closest: boolean;
}

/** Positions the app can actually cover: a venue liquidation price and a live spot. */
export function riskRows(
  positions: readonly RiskPosition[],
  prices: Partial<Record<RiskMarket, number>>,
  sigma: number | Partial<Record<RiskMarket, number>>,
): RiskRow[] {
  const rows: Omit<RiskRow, 'closest'>[] = [];
  for (const p of positions) {
    if (p.liquidation === null) continue;
    const spot = prices[p.market];
    const marketSigma = typeof sigma === 'number' ? sigma : sigma[p.market];
    const liquidation = Number(p.liquidation) / 1e6;
    if (!spot || !(spot > 0) || !(liquidation > 0) || !marketSigma || !(marketSigma > 0)) continue;
    const { barrier, direction } = triggerFor(liquidation, p.side);
    const crossed = p.side === 'long' ? liquidation >= spot : liquidation <= spot;
    const distancePct = crossed
      ? 0
      : Math.max(0, p.side === 'long' ? (spot - liquidation) / spot : (liquidation - spot) / spot);
    const chances = {} as Record<WindowKey, number>;
    for (const key of WINDOW_KEYS)
      chances[key] = touchProbability(spot, barrier, marketSigma, WINDOWS[key], direction);
    rows.push({
      address: p.address,
      venue: p.venue ?? 'venue',
      market: p.market,
      side: p.side,
      liquidation,
      trigger: barrier,
      direction,
      distancePct,
      crossed,
      chances,
    });
  }
  const nearest = Math.min(...rows.map((r) => r.distancePct));
  return rows.map((r, i) => ({
    ...r,
    closest: r.distancePct === nearest && rows.findIndex((x) => x.distancePct === nearest) === i,
  }));
}

/** The trigger rounded on the side that keeps the 0.5% buffer. */
const triggerText = (row: RiskRow) =>
  (
    (row.direction === 'down' ? Math.ceil(row.trigger * 100) : Math.floor(row.trigger * 100)) / 100
  ).toFixed(2);

export function coverQuery(row: RiskRow, payout = '100'): string {
  return new URLSearchParams({
    market: row.market,
    side: row.direction,
    trigger: triggerText(row),
    window: '24h',
    payout,
  }).toString();
}

export function riskShareText(wallet: string, row: RiskRow): string {
  const who = `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;
  const chance = (row.chances['24 h'] * 100).toFixed(2);
  return `${who} is ${(row.distancePct * 100).toFixed(1)}% from liquidation on ${row.market} ${row.side}. The model puts a 24 h touch at ${chance}%. Cover the risk on Kiss.`;
}
