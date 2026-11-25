// The sweep (PROTOCOL.md §9): every second of an armed cover's window gets checked against Pyth's
// signed prices, even the seconds the keeper didn't see live. It keeps, per cover, the publish-time
// ranges nobody has checked tick by tick, and re-checks them from Benchmarks, most urgent first.
// The I/O is injected, so the decisions are unit-tested apart from the network.
import { type HermesUpdate, type PriceTick, proofDeadline, provesTouch } from '@kiss/sdk';
import { type Coverage, coverageMatches, coverLifetime, type Range } from './coverage.ts';
import type { Watched } from './plan.ts';

/** Inclusive unix-second publish times. */
export type { Range } from './coverage.ts';

/** `ranges` (sorted, disjoint) with `r` added, merging overlaps and neighbours. */
export function addRange(ranges: readonly Range[], r: Range): Range[] {
  if (r[0] > r[1]) return [...ranges];
  let [from, to] = r;
  const before: Range[] = [];
  const after: Range[] = [];
  for (const x of ranges) {
    if (x[1] + 1 < from) before.push(x);
    else if (x[0] > to + 1) after.push(x);
    else {
      from = Math.min(from, x[0]);
      to = Math.max(to, x[1]);
    }
  }
  return [...before, [from, to], ...after];
}

/** `ranges` with every second of `r` taken out. */
export function removeRange(ranges: readonly Range[], r: Range): Range[] {
  const out: Range[] = [];
  for (const x of ranges) {
    if (x[1] < r[0] || x[0] > r[1]) out.push(x);
    else {
      if (x[0] < r[0]) out.push([x[0], r[0] - 1]);
      if (x[1] > r[1]) out.push([r[1] + 1, x[1]]);
    }
  }
  return out;
}

const holds = (ranges: readonly Range[], t: number) => ranges.some(([a, b]) => a <= t && t <= b);
const size = (ranges: readonly Range[]) => ranges.reduce((s, [a, b]) => s + b - a + 1, 0);

export interface SweepDeps {
  /** Every signed update of `feedId` from `from` for `seconds` (Benchmarks). */
  fetchRange: (feedId: string, from: number, seconds: number) => Promise<HermesUpdate[]>;
  /**
   * Posts `update` and proves `covers` with it; resolves to the covers whose proof failed for any
   * reason but someone else's proof (`NotArmed`), which are retried later.
   */
  prove: (update: HermesUpdate, tick: PriceTick, covers: Watched[]) => Promise<Watched[]>;
  /** The armed covers the keeper watches and isn't proving right now. */
  armed: () => Iterable<Watched>;
  /** Unix seconds on the cluster's clock. */
  now: () => number;
  restore?: (w: Watched, now: number) => Coverage | undefined;
  /** Synchronous durable invalidation BEFORE accepted coverage/proof IO. */
  invalidate?: (w: Watched, range: Range) => void;
}

/** Benchmarks has a second once Pyth has published it; younger seconds are the stream's. */
const SETTLE_SECS = 5;
const CHUNK_SECS = 60;

export function createSweeper(deps: SweepDeps) {
  const gaps = new Map<string, Range[]>();
  const known = new Map<string, { w: Watched; lifetime: string; generation: number }>();
  let generation = 0;
  let expiredUncheckedSecs = 0;
  const expired = new Set<string>();
  const lastSeen = new Map<string, number>();
  // Seconds through here have been opened as gaps or checked live/history. The gaps, not this
  // frontier, say what remains unchecked. It advances without needing another stream callback.
  const frontier = new Map<string, number>();
  const key = (w: Watched) => w.address.toBase58();
  const current = (w: Watched) => known.get(key(w))?.lifetime === coverLifetime(w);

  /** Adds `[from, to]`, clipped to the cover's window, to what is unchecked for it. */
  const open = (w: Watched, from: number, to: number) => {
    // Advancing the frontier cannot certify an unseen prefix (first/skipped/push crossing).
    const through = frontier.get(key(w)) ?? w.cover.windowStart - 1;
    const r: Range = [
      Math.max(Math.min(from, through + 1), w.cover.windowStart),
      Math.min(to, w.cover.windowEnd),
    ];
    const state = known.get(key(w));
    if (!state || !current(w) || r[0] > r[1]) return;
    deps.invalidate?.(w, r);
    state.generation = ++generation;
    gaps.set(key(w), addRange(gaps.get(key(w)) ?? [], r));
    frontier.set(key(w), Math.max(frontier.get(key(w)) ?? w.cover.windowStart - 1, r[1]));
  };

  return {
    /**
     * A cover is watched now. Whatever its feed already streamed past wasn't checked against it.
     * Idempotent; a cover that vanished from the watch list and came back counts as new.
     */
    watch(w: Watched) {
      if (current(w)) return;
      known.set(key(w), { w, lifetime: coverLifetime(w), generation: ++generation });
      gaps.delete(key(w));
      expired.delete(key(w));
      frontier.set(key(w), w.cover.windowStart - 1);
      const restored = deps.restore?.(w, deps.now());
      if (restored && coverageMatches(restored, w, deps.now())) {
        gaps.set(key(w), [...restored.gaps]);
        frontier.set(key(w), restored.frontier);
        return;
      }
      const seen = lastSeen.get(w.cover.feedId);
      if (seen !== undefined) open(w, Number.NEGATIVE_INFINITY, seen);
      frontier.set(
        key(w),
        Math.max(
          w.cover.windowStart - 1,
          Math.min(seen ?? w.cover.windowStart - 1, w.cover.windowEnd),
        ),
      );
    },

    /** Forgets every cover not in `keys`: proven, settled, or missing from the last read. */
    retain(keys: ReadonlySet<string>) {
      for (const k of known.keys()) {
        if (!keys.has(k)) {
          known.delete(k);
          gaps.delete(k);
          frontier.delete(k);
          expired.delete(k);
        }
      }
    },

    /**
     * A live tick has been checked against every watched cover of its feed but `skipped` (mid-proof
     * or resting), for which its second stays unchecked. Seconds the stream skipped since the
     * previous tick, or everything before the first, are unchecked for every cover of the feed.
     */
    onLiveTick(
      feedId: string,
      publishTime: number,
      watched: Iterable<Watched>,
      skipped: Iterable<Watched> = [],
    ) {
      const previous = lastSeen.get(feedId);
      // Late crossings/skipped ticks can invalidate previously checked seconds too.
      for (const w of skipped) open(w, publishTime, publishTime);
      if (previous !== undefined && publishTime < previous) return;
      for (const w of watched) {
        if (w.cover.feedId !== feedId) continue;
        if (!current(w)) continue;
        const through = frontier.get(key(w)) ?? w.cover.windowStart - 1;
        open(w, through + 1, publishTime - 1);
        frontier.set(key(w), Math.max(through, Math.min(publishTime, w.cover.windowEnd)));
      }
      lastSeen.set(feedId, publishTime);
    },

    /**
     * A proof with a tick published at `publishTime` failed. That second, and every tick the
     * keeper skipped for these covers while the proof was in flight, are unchecked again.
     */
    onFailedProof(covers: readonly Watched[], publishTime: number) {
      for (const w of covers) {
        open(w, publishTime, Math.max(publishTime, lastSeen.get(w.cover.feedId) ?? publishTime));
      }
    },

    /** Unchecked seconds across watched covers. */
    backlog(): number {
      let total = 0;
      for (const [k, { w }] of known) {
        if (deps.now() <= proofDeadline(w.cover)) total += size(gaps.get(k) ?? []);
      }
      return total;
    },

    /** Immutable conservative checkpoint: young seconds are always replayed after restart. */
    snapshot(): Coverage[] {
      const at = Math.floor(deps.now());
      return [...known.values()].map(({ w, lifetime }) => {
        const through = Math.max(
          w.cover.windowStart - 1,
          Math.min(frontier.get(key(w)) ?? w.cover.windowStart - 1, at - SETTLE_SECS),
        );
        return {
          address: key(w),
          lifetime,
          start: w.cover.windowStart,
          end: w.cover.windowEnd,
          deadline: proofDeadline(w.cover),
          frontier: through,
          at,
          gaps: (gaps.get(key(w)) ?? [])
            .filter(([a]) => a <= through)
            .map(([a, b]) => [a, Math.min(b, through)] as const),
        };
      });
    },
    expiredUncheckedSecs: () => expiredUncheckedSecs,

    /**
     * One Benchmarks request: the first unchecked minute of the cover with the nearest proof
     * deadline, checked against every cover of that feed missing it. Returns false when there
     * was nothing to do.
     */
    async step(): Promise<boolean> {
      const now = deps.now();
      const horizon = now - SETTLE_SECS;
      const armed = [...deps.armed()];
      let next: { w: Watched; from: number; deadline: number } | undefined;
      for (const w of armed) {
        const deadline = proofDeadline(w.cover);
        if (now > deadline) {
          if (!expired.has(key(w)) && current(w)) {
            const through = frontier.get(key(w)) ?? w.cover.windowStart - 1;
            expiredUncheckedSecs +=
              size(gaps.get(key(w)) ?? []) + Math.max(0, w.cover.windowEnd - through);
            expired.add(key(w));
          }
          // Still-Armed evidence survives a backward clock adjustment. Only an authoritative
          // transition/missing watch can discard it; backlog excludes past-deadline work.
          continue;
        }
        if (current(w)) {
          const through = frontier.get(key(w)) ?? w.cover.windowStart - 1;
          const to = Math.min(horizon, w.cover.windowEnd);
          open(w, through + 1, to);
          frontier.set(key(w), Math.max(through, to));
        }
        const first = gaps.get(key(w))?.[0];
        if (!first) continue;
        if (first[0] > horizon) continue;
        if (!next || deadline < next.deadline) next = { w, from: first[0], deadline };
      }
      if (!next) return false;

      const feedId = next.w.cover.feedId;
      const span: Range = [next.from, Math.min(next.from + CHUNK_SECS - 1, horizon)];
      const peers = armed.filter(
        (w) =>
          w.cover.feedId === feedId &&
          (gaps.get(key(w)) ?? []).some(([a, b]) => a <= span[1] && b >= span[0]),
      );
      const versions = new Map(peers.map((w) => [key(w), known.get(key(w))?.generation]));
      const unchanged = (w: Watched) =>
        current(w) && versions.get(key(w)) === known.get(key(w))?.generation;
      const updates = await deps.fetchRange(feedId, span[0], span[1] - span[0] + 1);
      const done = new Set<string>();
      const retry = new Map<string, number>();
      for (const update of updates) {
        const tick = update.ticks.find((t) => t.feedId === feedId);
        if (!tick || tick.publishTime < span[0] || tick.publishTime > span[1]) continue;
        const tripped = peers.filter(
          (w) =>
            !done.has(key(w)) &&
            current(w) &&
            !retry.has(key(w)) &&
            holds(gaps.get(key(w)) ?? [], tick.publishTime) &&
            deps.now() <= proofDeadline(w.cover) &&
            provesTouch({ ...tick, verification: { level: 'full' } }, w.cover),
        );
        if (tripped.length === 0) continue;
        const failed = new Set((await deps.prove(update, tick, tripped)).map(key));
        for (const w of tripped) {
          if (failed.has(key(w))) retry.set(key(w), tick.publishTime);
          else done.add(key(w));
        }
      }
      for (const w of peers) {
        if (!unchanged(w)) continue; // old work cannot erase a late invalidation or a refill
        if (done.has(key(w))) {
          gaps.delete(key(w));
          continue;
        }
        let left = removeRange(gaps.get(key(w)) ?? [], span);
        const failedAt = retry.get(key(w));
        if (failedAt !== undefined) left = addRange(left, [failedAt, failedAt]);
        if (left.length > 0) gaps.set(key(w), left);
        else gaps.delete(key(w));
      }
      return true;
    },
  };
}
