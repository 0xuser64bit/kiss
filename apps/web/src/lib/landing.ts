// The landing page's model: the line a position implies, the rungs around it, and the price of a
// cover. Pure functions, so the page and its tests agree on the numbers.
import {
  askFor,
  DEFAULT_POLICY,
  type Direction,
  premiumFor,
  type Side,
  touchProbability,
  triggerFor,
} from '@kiss/pricing';

/** A new Jupiter position's liquidation sits at 1/leverage from entry, less the venue's fees. */
export const NEW_POSITION_COSTS = 0.0034;
/** The cover the landing page reads out: 100 USDC of payout. */
export const PAYOUT = 100_000_000n;

/** Rounds a trigger to cents on the side that keeps the 0.5% buffer. */
export function roundedTrigger(value: number, direction: Direction): number {
  const cents = direction === 'down' ? Math.ceil(value * 100) : Math.floor(value * 100);
  return cents / 100;
}

export interface CoverTerms {
  liquidation: number;
  trigger: number;
  direction: Direction;
}

/** The liquidation and rounded trigger a new position at `leverage` implies. */
export function coverTermsFor(spot: number, leverage: number, side: Side): CoverTerms {
  if (!(spot > 0) || !(leverage > 0)) throw new RangeError('coverTermsFor: need a positive spot');
  const reach = 1 / leverage - NEW_POSITION_COSTS;
  const liquidation = spot * (side === 'long' ? 1 - reach : 1 + reach);
  const { barrier, direction } = triggerFor(liquidation, side);
  return { liquidation, trigger: roundedTrigger(barrier, direction), direction };
}

export type LadderKind = 'spot' | 'level' | 'trigger' | 'liquidation';

export interface LadderLevel {
  kind: LadderKind;
  price: number;
  /** Undefined for spot and the venue's liquidation: neither is a Kiss trigger. */
  chance: number | undefined;
}

/**
 * The rungs a cover reads out, from the highest price to the lowest: spot, three levels between it
 * and the trigger, the trigger, then the venue's liquidation. The levels sit at 25, 50 and 75% of
 * the trigger's distance, so the ladder keeps its shape as leverage moves the trigger.
 */
export function ladderLevels(
  spot: number,
  trigger: number,
  liquidation: number,
  direction: Direction,
  sigma: number,
  seconds: number,
): LadderLevel[] {
  if (![spot, trigger, liquidation, sigma, seconds].every(Number.isFinite)) return [];
  if (spot <= 0 || sigma <= 0 || seconds < 0) return [];
  const span = Math.abs(trigger - spot);
  if (!(span > 0)) {
    const rows: LadderLevel[] = [
      { kind: 'spot', price: spot, chance: undefined },
      {
        kind: 'trigger',
        price: trigger,
        chance: touchProbability(spot, trigger, sigma, seconds, direction),
      },
      { kind: 'liquidation', price: liquidation, chance: undefined },
    ];
    return direction === 'down' ? rows : rows.reverse();
  }
  const sign = direction === 'down' ? -1 : 1;
  const rows: LadderLevel[] = [
    { kind: 'spot', price: spot, chance: undefined },
    ...[0.25, 0.5, 0.75].map((fraction): LadderLevel => {
      const price = spot + sign * span * fraction;
      return {
        kind: 'level',
        price,
        chance: touchProbability(spot, price, sigma, seconds, direction),
      };
    }),
    {
      kind: 'trigger',
      price: trigger,
      chance: touchProbability(spot, trigger, sigma, seconds, direction),
    },
    { kind: 'liquidation', price: liquidation, chance: undefined },
  ];
  return direction === 'down' ? rows : rows.reverse();
}

/** The makers' default ask on a payout, rounded up to the unit. */
export function premiumForChance(chance: number, payout: bigint = PAYOUT): bigint {
  if (!Number.isFinite(chance) || chance < 0) return 0n;
  return premiumFor(payout, askFor(chance, DEFAULT_POLICY));
}

/** `conf / price` as a percentage, truncated to four decimal places without a float division. */
export function confidencePercent(conf: bigint, price: bigint): number | undefined {
  if (price <= 0n || conf < 0n) return undefined;
  return Number((conf * 1_000_000n) / price) / 10_000;
}

/** A compact relative-confidence label; tiny intervals keep four decimal places. */
export function formatConfidencePercent(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  if (value === 0) return '0.00%';
  return `${value < 0.1 ? value.toFixed(4) : value.toFixed(2)}%`;
}

export type VaultRelation = '=' | '≥' | '<';

/** The relation between one vault sample and the liabilities sampled beside it. */
export function vaultRelation(vault: bigint, liabilities: bigint): VaultRelation {
  return vault === liabilities ? '=' : vault > liabilities ? '≥' : '<';
}

/** One point of the pricing chart: a leverage, its chance of touch and the premium it implies. */
export function pricingPoint(
  spot: number,
  leverage: number,
  seconds: number,
  sigma: number,
  side: Side = 'long',
): { chance: number; premium: bigint } {
  const terms = coverTermsFor(spot, leverage, side);
  const chance = touchProbability(spot, terms.trigger, sigma, seconds, terms.direction);
  return { chance, premium: premiumForChance(chance) };
}
