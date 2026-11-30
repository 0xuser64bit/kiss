// A buyer-visible reference for a signed quote. This is the app's model at the current spot, not
// the maker's private fair value: it exists so a premium can be read against something legible.
import {
  askFor,
  DEFAULT_POLICY,
  type Direction,
  premiumFor,
  touchProbability,
} from '@kiss/pricing';

export interface PriceReference {
  fair: number;
  defaultPremium: bigint;
  delta: bigint;
  deltaBps: number;
  label: string;
}

export interface PriceReferenceInput {
  spot: number;
  barrier: number;
  sigma: number;
  seconds: number;
  direction: Direction;
  payout: bigint;
  premium: bigint;
}

export function priceReference(input: PriceReferenceInput): PriceReference | undefined {
  const { spot, barrier, sigma, seconds, direction, payout, premium } = input;
  if (
    ![spot, barrier, sigma, seconds].every(Number.isFinite) ||
    spot <= 0 ||
    sigma <= 0 ||
    seconds <= 0 ||
    payout <= 0n
  )
    return undefined;

  const fair = touchProbability(spot, barrier, sigma, seconds, direction);
  const defaultPremium = premiumFor(payout, askFor(fair, DEFAULT_POLICY));
  const delta = premium - defaultPremium;
  const deltaBps = Number((delta * 10_000n) / payout);
  const magnitude = `${Math.abs(deltaBps)} bps`;
  const label =
    delta === 0n
      ? 'at the default ask'
      : delta > 0n
        ? `${magnitude} above the default ask`
        : `${magnitude} below the default ask`;

  return { fair, defaultPremium, delta, deltaBps, label };
}
