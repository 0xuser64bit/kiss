// A wallet's Phoenix Perps positions, read-only: one Hawkeye asset view per market to find the
// position, then one liquidation view for each market that has one. The trader account is checked
// first, so a wallet with no Phoenix account costs one `getAccountInfo`, not three failed
// simulations. Like packages/jupiter, nothing here signs or writes.
import type { Connection, PublicKey } from '@solana/web3.js';
import { MARKETS, type PhoenixMarket } from './constants.ts';
import {
  baseLotsToUnits,
  decodeAsset,
  decodeLiquidation,
  type HawkeyeAsset,
  type HawkeyeLiquidation,
  type LiquidationStatus,
  type PhoenixSide,
  quoteLotsPerBaseLotToUsd,
  simulateHawkeyeView,
  ticksToUsd,
} from './hawkeye.ts';
import { traderAccountPda } from './pda.ts';

export interface PhoenixPosition {
  symbol: PhoenixMarket['symbol'];
  /** The trader account (a PDA of the authority): stable per wallet and subaccount. */
  address: PublicKey;
  side: Exclude<PhoenixSide, 'flat' | 'unknown'>;
  /** Signed base lots, and the size in base units. */
  baseLots: bigint;
  sizeUnits: number;
  /** Entry and mark, USD per base unit; entry is null when the venue reports none. */
  entryUsd: number | null;
  markUsd: number;
  /** The venue's own liquidation price, when it reports one in bounds; otherwise null. */
  liquidationUsd: number | null;
  liquidationStatus: LiquidationStatus;
  /** The account's cross-margin collateral after discounts, shared by every position. */
  effectiveCollateralUsd: number;
  /** The position's value at mark, USD, signed like the lots. */
  positionValueUsd: number;
}

/**
 * Combines one market's two views. Pure, so the fixtures test it directly: no position, or
 * position and liquidation views that disagree about its existence, both return undefined.
 */
export function phoenixPosition(
  market: PhoenixMarket,
  address: PublicKey,
  asset: HawkeyeAsset,
  liquidation: HawkeyeLiquidation,
): PhoenixPosition | undefined {
  if (asset.baseLots === 0n) return undefined;
  const side = asset.baseLots > 0n ? 'long' : 'short';
  const liqStatus = liquidation.status;
  return {
    symbol: market.symbol,
    address,
    side,
    baseLots: asset.baseLots,
    sizeUnits: baseLotsToUnits(asset.baseLots, market),
    entryUsd:
      asset.entryPriceQuoteLotsPerBaseLot > 0n
        ? quoteLotsPerBaseLotToUsd(asset.entryPriceQuoteLotsPerBaseLot, market)
        : null,
    markUsd: ticksToUsd(asset.markPriceTicks, market),
    liquidationUsd:
      liqStatus === 'found' || liqStatus === 'already_liquidatable'
        ? ticksToUsd(liquidation.liquidationPriceTicks, market)
        : null,
    liquidationStatus: liqStatus,
    effectiveCollateralUsd: Number(liquidation.effectiveCollateralQuoteLots) / 1_000_000,
    positionValueUsd: Number(asset.positionValueQuoteLots) / 1_000_000,
  };
}

/**
 * The wallet's open Phoenix Perps positions. Throws only when the RPC itself fails; a Hawkeye
 * view that errors (most often: the trader account has no such market) skips that market, so a
 * wallet without a Phoenix account reads as an empty list.
 */
export async function readPhoenixPositions(
  connection: Connection,
  authority: PublicKey,
): Promise<PhoenixPosition[]> {
  const traderAccount = traderAccountPda(authority);
  if ((await connection.getAccountInfo(traderAccount)) === null) return [];
  const blockhash = (await connection.getLatestBlockhash()).blockhash;
  const positions: PhoenixPosition[] = [];
  for (const market of MARKETS) {
    const assetView = await simulateHawkeyeView(
      connection,
      { kind: 'margin_for_asset', traderAccount, market },
      blockhash,
    );
    if (assetView.err || !assetView.bytes) continue;
    const asset = decodeAsset(assetView.bytes);
    if (!asset.hasPositionOrOrders && asset.baseLots === 0n) continue;
    const liquidationView = await simulateHawkeyeView(
      connection,
      { kind: 'liquidation_price', traderAccount, market },
      blockhash,
    );
    if (liquidationView.err || !liquidationView.bytes) continue;
    const liquidation = decodeLiquidation(liquidationView.bytes);
    const position = phoenixPosition(market, traderAccount, asset, liquidation);
    if (position) positions.push(position);
  }
  return positions;
}
