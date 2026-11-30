// Hyperliquid's public clearinghouse state, reduced to the same position shape the ticket already
// reads from Jupiter and Phoenix. The venue reports liquidationPx directly, so no formula is used.
export type HlMarket = 'SOL' | 'ETH' | 'BTC';

export interface HlPosition {
  address: string;
  venue: 'hyperliquid';
  market: HlMarket;
  side: 'long' | 'short';
  collateral: 'USDC';
  entry: string;
  sizeUsd: string;
  collateralUsd: string;
  liquidation: string;
  leverage: number;
  openTime: 0;
}

interface HlAsset {
  position: {
    coin: string;
    entryPx: string;
    liquidationPx: string | null;
    leverage: { value: number };
    marginUsed: string;
    positionValue: string;
    szi: string;
  };
}

export interface HlState {
  assetPositions?: readonly HlAsset[];
}

const MARKETS: readonly HlMarket[] = ['SOL', 'ETH', 'BTC'];
const usdc = (value: string) => Math.round(Number(value) * 1e6).toString();

export const isHyperliquidAddress = (value: string) => /^0x[0-9a-fA-F]{40}$/.test(value);

export function parseHyperliquidState(user: string, state: HlState): HlPosition[] {
  const positions: HlPosition[] = [];
  for (const asset of state.assetPositions ?? []) {
    const p = asset?.position;
    if (!p) continue;
    const market = MARKETS.find((m) => m === p.coin);
    if (!market || p.liquidationPx === null) continue;
    const entry = Number(p.entryPx);
    const liquidation = Number(p.liquidationPx);
    const sizeUsd = Math.abs(Number(p.positionValue));
    const collateralUsd = Math.abs(Number(p.marginUsed));
    const size = Number(p.szi);
    if (![entry, liquidation, sizeUsd, collateralUsd, size].every(Number.isFinite)) continue;
    if (entry <= 0 || liquidation <= 0 || sizeUsd <= 0) continue;
    positions.push({
      address: `${user.toLowerCase()}:${market}`,
      venue: 'hyperliquid',
      market,
      side: size >= 0 ? 'long' : 'short',
      collateral: 'USDC',
      entry: usdc(p.entryPx),
      sizeUsd: usdc(String(sizeUsd)),
      collateralUsd: usdc(String(collateralUsd)),
      liquidation: usdc(p.liquidationPx),
      leverage: p.leverage.value,
      openTime: 0,
    });
  }
  return positions;
}
