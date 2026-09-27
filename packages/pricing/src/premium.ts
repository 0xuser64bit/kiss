/** A maker's markup policy (PRICING.md §3). */
export interface PremiumPolicy {
  /** Multiplicative markup on the fair probability, in basis points. */
  markupBps: number;
  /** Added to the ask, in basis points: pays for fees and rent. */
  floorBps: number;
  /** The highest probability a maker quotes, and the cap on the ask. */
  maxProb: number;
}

export const DEFAULT_POLICY: PremiumPolicy = { markupBps: 1_500, floorBps: 20, maxProb: 0.95 };

/** Premiums are computed in float64, exact while the payout stays below 2^53 units. */
const MAX_EXACT_UNITS = BigInt(Number.MAX_SAFE_INTEGER);

/** `min(maxProb, fair × (1 + markup) + floor)`: the price per unit of payout. */
export function askFor(fair: number, policy: PremiumPolicy = DEFAULT_POLICY): number {
  return Math.min(
    policy.maxProb,
    fair * (1 + policy.markupBps / 10_000) + policy.floorBps / 10_000,
  );
}

/**
 * `ceil(payoutUnits × ask)` in USDC base units: rounding up is safe for the maker. The caller
 * refuses when `fair > maxProb`, and unless `0 < premium < payoutUnits`.
 */
export function premiumFor(payoutUnits: bigint, ask: number): bigint {
  if (payoutUnits <= 0n || payoutUnits > MAX_EXACT_UNITS) {
    throw new RangeError('premiumFor: payout out of range');
  }
  if (!Number.isFinite(ask) || ask < 0) throw new RangeError('premiumFor: ask must be finite');
  return BigInt(Math.ceil(Number(payoutUnits) * ask));
}

/** Rejects policies that could quote a premium of zero or of the whole payout. */
export function checkPolicy(policy: PremiumPolicy): void {
  const { markupBps, floorBps, maxProb } = policy;
  if (!(markupBps >= 0 && floorBps >= 1 && maxProb > 0 && maxProb <= 0.99)) {
    throw new RangeError(
      'premium policy: need markupBps >= 0, floorBps >= 1 and 0 < maxProb <= 0.99',
    );
  }
}
