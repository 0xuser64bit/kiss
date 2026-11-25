import { proofDeadline } from '@kiss/sdk';
import { type Coverage, coverageMatches, type Range } from './coverage.ts';
import type { Watched } from './plan.ts';
import { addRange } from './sweep.ts';

export interface RecoveryLimits {
  outageSecs: number;
  proofSecs: number;
}
const DEFAULT_LIMITS: RecoveryLimits = { outageSecs: 60, proofSecs: 60 };

/** Conservative deadline-prefix alert, not fill admission or guaranteed oracle/chain throughput. */
export function recoveryBudget(
  covers: Iterable<Watched>,
  durable: (w: Watched, now: number) => Coverage | undefined,
  current: readonly Coverage[],
  now: number,
  limits: RecoveryLimits = DEFAULT_LIMITS,
) {
  let requests = 0;
  let requiredSecs = limits.outageSecs;
  let atRisk = 0;
  const fresh = new Map(current.map((r) => [r.address, r]));
  for (const w of [...covers].sort((a, b) => proofDeadline(a.cover) - proofDeadline(b.cover))) {
    const r = durable(w, now);
    const saved = r && coverageMatches(r, w, now) ? r : undefined;
    const to = Math.min(w.cover.windowEnd, Math.floor(now + limits.outageSecs));
    let gaps: Range[] = saved ? [...saved.gaps] : [];
    gaps = addRange(gaps, [saved ? saved.frontier + 1 : w.cover.windowStart, to]);
    const newer = fresh.get(w.address.toBase58());
    if (newer && coverageMatches(newer, w, now)) {
      for (const span of newer.gaps) gaps = addRange(gaps, span);
    }
    const needed = gaps.reduce((n, [a, b]) => n + Math.ceil((b - a + 1) / 60), 0);
    requests += needed;
    requiredSecs += needed * 16.2 + limits.proofSecs;
    if (requiredSecs > proofDeadline(w.cover) - now) atRisk++;
  }
  return {
    requests,
    requiredSecs,
    atRisk,
    outageSecs: limits.outageSecs,
    fetchSecs: 15,
    spacingSecs: 1.2,
    proofSecs: limits.proofSecs,
  };
}
