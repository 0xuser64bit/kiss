// Response bodies of the app's route handlers, shared by the server and the client.

export interface PriceBody {
  source: 'hermes' | 'push-feed';
  prices: Record<
    string,
    { feedId: string; price: string; conf: string; expo: number; publishTime: number }
  >;
}

export interface PositionBody {
  wallet: string;
  positions: Array<{
    address: string;
    market: 'SOL' | 'ETH' | 'BTC';
    side: 'long' | 'short';
    collateral: string;
    /** USD with 6 decimals, as decimal strings. */
    entry: string;
    sizeUsd: string;
    collateralUsd: string;
    liquidation: string;
    leverage: number;
    openTime: number;
  }>;
}
