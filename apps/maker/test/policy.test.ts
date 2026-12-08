import { DEFAULT_POLICY } from '@kiss/pricing';
import { FEEDS, type PriceTick } from '@kiss/sdk';
import { describe, expect, it } from 'vitest';
import { type CoverRequest, type Policy, priceCover } from '../src/policy.ts';

const NOW = 1_790_000_000;
const CLOCK = { chain: NOW, machine: NOW };
const policy: Policy = {
  ...DEFAULT_POLICY,
  minDistanceBps: 50,
  maxConfBps: 50,
  maxPayout: 100_000_000n,
  maxPriceAgeSecs: 10,
  startDelaySecs: 3,
};
const tick: PriceTick = {
  feedId: FEEDS['SOL/USD'],
  price: 20_000_000_000n, // $200
  conf: 2_000_000n, // 1 bp
  expo: -8,
  publishTime: NOW - 2,
};
// PRICING.md P1: a 10x long, trigger $182, 24 h, σ 0.60, 100 USDC.
const p1: CoverRequest = {
  direction: 'down',
  barrier: 18_200_000_000n,
  expo: -8,
  windowEnd: NOW + 86_400,
  payout: 100_000_000n,
};
const price = (
  over: Partial<CoverRequest> = {},
  t: Partial<PriceTick> = {},
  free = 10n ** 12n,
  sigma: number | undefined = 0.6,
) => priceCover({ ...p1, ...over }, { ...tick, ...t }, sigma, free, policy, CLOCK);

describe('maker policy (PRICING.md §3–4)', () => {
  it('prices P1 at the golden premium, from now to window end', () => {
    const r = price();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.priced.premium).toBe(522_238n);
    expect(r.priced.tSeconds).toBe(86_400);
    expect(r.priced.fair).toBeCloseTo(0.0028020658, 9);
  });

  it('refuses in the spec order', () => {
    expect(priceCover(p1, tick, undefined, 10n ** 12n, policy, CLOCK)).toEqual({
      ok: false,
      reason: 'unsupported_feed',
    });
    expect(priceCover(p1, undefined, 0.6, 10n ** 12n, policy, CLOCK)).toEqual({
      ok: false,
      reason: 'unsupported_feed',
    });
    expect(price({}, { publishTime: NOW - 11 })).toEqual({ ok: false, reason: 'stale_price' });
    expect(price({}, { publishTime: NOW - 10 }).ok).toBe(true);
    expect(price({}, { conf: 100_000_001n })).toEqual({ ok: false, reason: 'wide_confidence' });
    expect(price({}, { conf: 100_000_000n }).ok).toBe(true);
    expect(price({ barrier: 20_000_000_000n })).toEqual({ ok: false, reason: 'barrier_crossed' });
    expect(price({ direction: 'up', barrier: 19_000_000_000n })).toEqual({
      ok: false,
      reason: 'barrier_crossed',
    });
    expect(price({ barrier: 19_950_000_000n })).toEqual({ ok: false, reason: 'too_close' });
    expect(price({ windowEnd: NOW + 3 + 59 })).toEqual({
      ok: false,
      reason: 'window_out_of_range',
    });
    expect(price({ windowEnd: NOW + 2_592_001 })).toEqual({
      ok: false,
      reason: 'window_out_of_range',
    });
    expect(price({ payout: 100_000_001n })).toEqual({ ok: false, reason: 'payout_too_large' });
    // P3 at 20x for 7 days: fair 0.59 is fine; a trigger 0.6% away for 30 days is not.
    expect(price({ barrier: 19_880_000_000n, windowEnd: NOW + 2_592_000 })).toEqual({
      ok: false,
      reason: 'prob_too_high',
    });
    expect(price({}, {}, 100_000_000n - 522_238n - 1n)).toEqual({
      ok: false,
      reason: 'insufficient_capital',
    });
    expect(price({}, {}, 100_000_000n - 522_238n).ok).toBe(true);
  });

  it('uses the maker-safe window: priced from now, not from the fill', () => {
    const r = price({ windowEnd: NOW + 600, barrier: 19_700_000_000n });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.priced.tSeconds).toBe(600);
  });

  it('judges the window by the cluster clock and the price age by the machine clock', () => {
    // The cluster runs 30 s ahead of this machine. Pyth stamps prices in real time, so the tick is
    // 2 s old; the window must still be measured from the cluster's now, as the program does.
    const ahead = { chain: NOW + 30, machine: NOW };
    const at = (windowEnd: number) =>
      priceCover(
        { ...p1, windowEnd, barrier: 19_700_000_000n },
        tick,
        0.6,
        10n ** 12n,
        policy,
        ahead,
      );
    expect(at(NOW + 30 + 3 + 59)).toEqual({ ok: false, reason: 'window_out_of_range' });
    const r = at(NOW + 30 + 3 + 60);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.priced.tSeconds).toBe(63);
    expect(priceCover(p1, tick, 0.6, 10n ** 12n, policy, { chain: NOW, machine: NOW + 9 })).toEqual(
      { ok: false, reason: 'stale_price' },
    );
  });

  it('refuses while the cluster clock lags this machine by more than the start delay', () => {
    // Lag 4 s > delay 3 s: a price published 1 s before the fill would open inside the window.
    const lagging = (lag: number) =>
      priceCover(p1, tick, 0.6, 10n ** 12n, policy, { chain: NOW - lag, machine: NOW });
    expect(lagging(4)).toEqual({ ok: false, reason: 'clock_lag' });
    expect(lagging(3).ok).toBe(true);
    // Ahead is harmless: the window only opens later.
    expect(lagging(-30).ok).toBe(true);
    // After the price checks: a stale price is still reported as stale.
    expect(price({}, { publishTime: NOW - 11 })).toEqual({ ok: false, reason: 'stale_price' });
  });

  it('refuses when the chain-derived clock and balance are too old to trust', () => {
    // A failed chain read makes the offset and free balance unknown: refuse like a lagging clock.
    expect(priceCover(p1, tick, 0.6, 10n ** 12n, policy, { ...CLOCK, stale: true })).toEqual({
      ok: false,
      reason: 'clock_lag',
    });
    expect(priceCover(p1, tick, 0.6, 10n ** 12n, policy, { ...CLOCK, stale: false }).ok).toBe(true);
  });

  it('checks the feed before staleness, confidence and clock lag', () => {
    const wrongExpo = { ...tick, expo: -6, publishTime: NOW - 1_000 };
    expect(priceCover(p1, wrongExpo, 0.6, 10n ** 12n, policy, CLOCK)).toEqual({
      ok: false,
      reason: 'unsupported_feed',
    });
    const lagging = { chain: NOW - 30, machine: NOW };
    expect(priceCover(p1, wrongExpo, 0.6, 10n ** 12n, policy, lagging)).toEqual({
      ok: false,
      reason: 'unsupported_feed',
    });
  });

  it('quotes up covers', () => {
    const r = price({ direction: 'up', barrier: 21_800_000_000n });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.priced.fair).toBeCloseTo(0.0058123175, 9); // P5
  });
});
