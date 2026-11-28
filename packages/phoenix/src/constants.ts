// Phoenix Perpetuals on mainnet (RESEARCH.md §4). Addresses are Phoenix's own deployment,
// cross-checked on 28 Nov 2026: the global config, perp asset map, trader-index and buffer arenas
// against `GET https://perp-api.phoenix.trade/v1/view/exchange` → `keys`; the markets' pubkeys and
// tick sizes against its `markets`; the spline and trader PDAs against live accounts. Hawkeye is
// Phoenix's read-only margin and liquidation-price program (docs.phoenix.trade/sdk/on-chain-programs.md).
import { PublicKey } from '@solana/web3.js';

export const PHOENIX_PROGRAM_ID = new PublicKey('EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih');
export const HAWKEYE_PROGRAM_ID = new PublicKey('RiSeVw3ZjNfsaXPRb4mgaqYaEEt41pNNJoDvVh7pgQj');
export const PHOENIX_GLOBAL_CONFIG = new PublicKey('2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ');
export const PERP_ASSET_MAP = new PublicKey('2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC');

// Dynamic arenas the Hawkeye views read in full; one of each today. If Phoenix grows them, the
// new addresses appear in the exchange metadata's `globalTraderIndex` / `activeTraderBuffer`
// arrays and these lists follow.
export const GLOBAL_TRADER_INDEX = [
  new PublicKey('HCrPXLByGqRh2szQi3gj7oRdRVBNi1gccAyn4CQCT3HK'),
] as const;
export const ACTIVE_TRADER_BUFFER = [
  new PublicKey('2U32rSzzrQS3eVmGHsnbw5kcqKF3wQXpHGd3hMq5YJok'),
] as const;

// A funded mainnet account Phoenix's own SDK uses as the fee payer of read-only simulations.
export const SIMULATION_FEE_PAYER = new PublicKey('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM');

export interface PhoenixMarket {
  readonly symbol: 'SOL' | 'ETH' | 'BTC';
  /** The perp asset id the Hawkeye asset views take. */
  readonly assetId: number;
  /** The market (orderbook) account; its spline collection is derived from this. */
  readonly market: PublicKey;
  readonly spline: PublicKey;
  /** Quote lots per price tick; a tick is `tickSize × 10^baseLotsDecimals / 10^6` USD. */
  readonly tickSize: number;
  readonly baseLotsDecimals: number;
}

export const MARKETS: readonly PhoenixMarket[] = [
  {
    symbol: 'SOL',
    assetId: 0,
    market: new PublicKey('71Si24E4uc3oCaPbPZTozC1ptSNNqygjjebxSmErSsC2'),
    spline: new PublicKey('EVhkquLbfm5rDRXtZu9FoyDSXX5mYq2EYU6yD8zfKEqM'),
    tickSize: 100,
    baseLotsDecimals: 2,
  },
  {
    symbol: 'ETH',
    assetId: 2,
    market: new PublicKey('9u7aqptdRFbsnnoHtjK13E5JkeM14EW5fAKTRPidVF88'),
    spline: new PublicKey('DN7uE4FBSs9Uy6V3GNvAbTdUMufY1hBkdy3JV1UfYdg'),
    tickSize: 100,
    baseLotsDecimals: 3,
  },
  {
    symbol: 'BTC',
    assetId: 1,
    market: new PublicKey('AXFz1MuzMUBHi5UKJuK3FDCQ73o3rSzubGU2mPr4LLU7'),
    spline: new PublicKey('Dh9NrYjzzdvcYgFSbrkATQ1rPkPjDovXWnFVhfWmD2ZF'),
    tickSize: 100,
    baseLotsDecimals: 4,
  },
] as const;

/** Quote lots are USDC's six decimals (RESEARCH.md §4). */
export const QUOTE_LOTS_PER_USD = 1_000_000n;
