/**
 * PRICING.md §5: maker B's volatility, an EWMA of one-minute log returns. λ 0.998 is a half-life of
 * about 5.8 hours of minutes, for covers of an hour to a week. RiskMetrics' 0.94 is meant for daily
 * returns; on minutes it remembers about 11, and a quiet quarter-hour priced a day of cover.
 */
export const EWMA_LAMBDA = 0.998;
export const MINUTES_PER_YEAR = 525_600;
export const SIGMA_FLOOR = 0.2;
export const SIGMA_CAP = 3;
/** Until this many returns are collected, maker B quotes with its fixed σ. */
export const EWMA_MIN_RETURNS = 30;

/** σ from one price per minute, seeded with `sigmaFixed`, before clamping. */
export function ewmaSigma(
  minutePrices: readonly number[],
  sigmaFixed: number,
  lambda: number = EWMA_LAMBDA,
): number {
  let variance = sigmaFixed ** 2 / MINUTES_PER_YEAR;
  let previous: number | undefined;
  for (const price of minutePrices) {
    if (previous !== undefined) {
      const r = Math.log(price / previous);
      variance = lambda * variance + (1 - lambda) * r * r;
    }
    previous = price;
  }
  return Math.sqrt(variance * MINUTES_PER_YEAR);
}

/**
 * PRICING.md §5: the σ to price a cover of `tSeconds` with. Volatility mean-reverts, so this is the
 * average variance expected over the horizon: `sigmaNow` (the EWMA), decaying toward `sigmaLong`
 * at the EWMA's own memory, 1 / (1 − λ) minutes.
 */
export function termSigma(
  sigmaNow: number,
  sigmaLong: number,
  tSeconds: number,
  lambda: number = EWMA_LAMBDA,
): number {
  const x = tSeconds / (60 / (1 - lambda));
  if (!(x > 0)) return sigmaNow;
  const share = (1 - Math.exp(-x)) / x;
  return Math.sqrt(sigmaLong ** 2 + (sigmaNow ** 2 - sigmaLong ** 2) * share);
}

export function clampSigma(sigma: number): number {
  return Math.min(SIGMA_CAP, Math.max(SIGMA_FLOOR, sigma));
}

export interface EwmaTracker {
  /** Feed every price tick; the last one in each minute becomes that minute's close. */
  onPrice(price: number, unixSeconds: number): void;
  /** The σ to quote with: `sigmaFixed` until 30 returns, then the clamped EWMA. */
  sigma(): number;
  /** Returns collected so far. */
  returns(): number;
}

export function ewmaTracker(sigmaFixed: number, lambda: number = EWMA_LAMBDA): EwmaTracker {
  let variance = sigmaFixed ** 2 / MINUTES_PER_YEAR;
  let count = 0;
  let minute: number | undefined;
  let last: number | undefined;
  let close: number | undefined;
  return {
    onPrice(price, unixSeconds) {
      if (!(price > 0) || !Number.isFinite(unixSeconds)) return;
      const m = Math.floor(unixSeconds / 60);
      if (minute !== undefined && m < minute) return; // out of order
      if (minute !== undefined && m > minute && last !== undefined) {
        // The minute boundary passed: the previous minute's last price is its close.
        if (close !== undefined) {
          const r = Math.log(last / close);
          variance = lambda * variance + (1 - lambda) * r * r;
          count += 1;
        }
        close = last;
      }
      minute = m;
      last = price;
    },
    sigma() {
      return count < EWMA_MIN_RETURNS
        ? sigmaFixed
        : clampSigma(Math.sqrt(variance * MINUTES_PER_YEAR));
    },
    returns() {
      return count;
    },
  };
}
