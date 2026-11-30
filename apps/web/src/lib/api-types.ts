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
    /** Which mainnet venue the position was read from. */
    venue: 'jupiter' | 'phoenix' | 'hyperliquid';
    market: 'SOL' | 'ETH' | 'BTC';
    side: 'long' | 'short';
    /** Jupiter only: the collateral custody symbol. */
    collateral: string;
    /** USD with 6 decimals, as decimal strings. */
    entry: string;
    sizeUsd: string;
    collateralUsd: string;
    /** Null when the venue reports no liquidation price in bounds (Phoenix's small positions). */
    liquidation: string | null;
    /** Null for Phoenix, whose cross-margin account has no per-position leverage. */
    leverage: number | null;
    /** Phoenix only: the size in base units, as a decimal string. */
    size?: string;
    /** Phoenix only: why there is no liquidation price, when there is none. */
    liquidationStatus?: string;
    openTime: number;
  }>;
  /** Venues whose read failed; their positions are simply absent, not none. */
  degraded?: string[];
}
