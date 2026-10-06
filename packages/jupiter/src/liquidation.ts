import type { Custody, Position } from './accounts.ts';
import { BPS_POWER, RATE_POWER } from './constants.ts';

const divCeil = (a: bigint, b: bigint) => (a + b - 1n) / b;

/**
 * The price at which Jupiter liquidates `position`, USD with 6 decimals, following the community
 * reference (get-liquidation-price.ts) in exact integer arithmetic: the loss the position may take
 * is size/maxLeverage plus the close fee (base plus price impact) plus borrow fees accrued since the
 * position's snapshot. Borrow fees keep accruing, so the price drifts toward the mark over time.
 */
export function liquidationPrice(
  position: Position,
  custody: Custody,
  collateralCustody: Custody,
): bigint {
  const { sizeUsd, collateralUsd, price } = position;
  if (sizeUsd <= 0n || position.side === 'none') throw new RangeError('position is closed');
  if (custody.maxLeverage <= 0n) throw new RangeError('custody maxLeverage must be positive');
  if (collateralCustody.cumulativeInterestRate < position.cumulativeInterestSnapshot) {
    throw new RangeError('stale borrow-rate snapshot');
  }
  const priceImpactFeeBps =
    custody.tradeImpactFeeScalar > 0n
      ? divCeil(sizeUsd * BPS_POWER, custody.tradeImpactFeeScalar)
      : 0n;
  const closeFeeUsd = (sizeUsd * (custody.decreasePositionBps + priceImpactFeeBps)) / BPS_POWER;
  const borrowFeeUsd =
    ((collateralCustody.cumulativeInterestRate - position.cumulativeInterestSnapshot) * sizeUsd) /
    RATE_POWER;
  const maxLossUsd = (sizeUsd * BPS_POWER) / custody.maxLeverage + closeFeeUsd + borrowFeeUsd;
  const gap = maxLossUsd > collateralUsd ? maxLossUsd - collateralUsd : collateralUsd - maxLossUsd;
  const maxPriceDiff = (gap * price) / sizeUsd;
  const underwater = maxLossUsd > collateralUsd;
  if (position.side === 'long') return underwater ? price + maxPriceDiff : price - maxPriceDiff;
  return underwater ? price - maxPriceDiff : price + maxPriceDiff;
}

/** Leverage as size over collateral. */
export function leverage(position: Position): number {
  return position.collateralUsd > 0n
    ? Number(position.sizeUsd) / Number(position.collateralUsd)
    : Infinity;
}
