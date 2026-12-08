// Buying availability: one honest answer for the ticket and the landing page.
// Pure so it can be tested without a wallet, a network or a clock.
export type ProgramState =
  | 'loading'
  | 'unreachable'
  | 'missing'
  | 'misconfigured'
  | 'paused'
  | 'ready';

export type AvailabilityLevel = 'live' | 'degraded' | 'paused' | 'unavailable' | 'loading';

export interface Availability {
  level: AvailabilityLevel;
  label: string;
  detail: string;
  canBuy: boolean;
}

const paused = (detail: string): Availability => ({
  level: 'unavailable',
  label: 'Buying is paused',
  detail,
  canBuy: false,
});

/** A maker's health, with the per-feed freshness a current maker reports (PROTOCOL.md §8). */
export interface MakerHealthView {
  ok: boolean;
  staleFeeds?: readonly string[];
}

/**
 * Derives the state a visitor should see before they try to buy. A maker that cannot price is a
 * maker that cannot sell, so a dead quote service stops the flow instead of showing a broken race.
 *
 * When `feedId` is given, a maker whose health names that feed stale is not counted as quoting it:
 * a maker can be up for one market and down for another (ETH/USD's keyless push feed runs minutes
 * behind the others, RESEARCH.md §1), and the visitor must see the answer for the market in hand.
 */
export function buyingAvailability(
  makers: readonly MakerHealthView[] | undefined,
  program: ProgramState,
  loading = false,
  feedId?: string,
): Availability {
  const quotes = (m: MakerHealthView) =>
    m.ok && !(feedId !== undefined && (m.staleFeeds ?? []).includes(feedId));
  if (program === 'loading')
    return {
      level: 'loading',
      label: 'Reading Kiss',
      detail: 'Loading the program configuration…',
      canBuy: false,
    };
  if (program === 'paused')
    return {
      level: 'paused',
      label: 'New covers are paused',
      detail: 'Existing covers, proofs and settlement are unaffected.',
      canBuy: false,
    };
  if (program === 'misconfigured')
    return paused('This deployment points at a different USDC mint. Buying is off.');
  if (program === 'missing') return paused('Kiss has no configuration on this cluster yet.');
  if (program === 'unreachable') return paused('Kiss cannot be read on this cluster yet.');
  if (!makers) {
    return loading
      ? {
          level: 'loading',
          label: 'Checking makers',
          detail: 'Reading maker health…',
          canBuy: false,
        }
      : paused('Maker health is unavailable; retrying shortly.');
  }
  if (makers.length === 0) return paused('No makers are configured for this deployment.');

  const healthy = makers.filter(quotes).length;
  if (healthy === 0) {
    // Distinguish "no maker is up" from "every maker is up but this market's feed is stale" so the
    // visitor knows a different market may still work.
    const allUp = makers.every((m) => m.ok);
    return allUp
      ? paused('No maker has a live price for this market right now. Try another market.')
      : paused('No maker can quote right now. Existing covers and proofs are unaffected.');
  }
  if (healthy === makers.length) {
    const who =
      makers.length === 2
        ? 'Both makers'
        : makers.length === 1
          ? 'The maker'
          : `All ${makers.length} makers`;
    return {
      level: 'live',
      label: 'Quoting now',
      detail: `${who} ${makers.length === 1 ? 'is' : 'are'} signing quotes. Buying works.`,
      canBuy: true,
    };
  }
  return {
    level: 'degraded',
    label: 'Fewer quotes',
    detail: `${healthy} of ${makers.length} makers are quoting. Buying works with fewer offers.`,
    canBuy: true,
  };
}
