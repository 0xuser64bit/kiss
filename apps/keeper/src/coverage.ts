import { createHash } from 'node:crypto';
import { proofDeadline } from '@kiss/sdk';
import type { Watched } from './plan.ts';

/** Inclusive unix-second publish times. */
export type Range = readonly [from: number, to: number];
export interface Coverage {
  address: string;
  lifetime: string;
  start: number;
  end: number;
  deadline: number;
  frontier: number;
  gaps: readonly Range[];
  at: number;
}

/** Bind every immutable Cover field, never a terminal state or a mutable trip receipt. */
export function coverLifetime({ cover: c }: Watched): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        c.maker.toBase58(),
        c.buyer.toBase58(),
        c.feedId,
        c.direction,
        c.barrier.toString(),
        c.expo,
        c.windowStart,
        c.windowEnd,
        c.graceSecs,
        c.maxConfBps,
        c.payout.toString(),
        c.premium.toString(),
        c.nonce.toString(),
        c.bump,
      ]),
    )
    .digest('hex');
}

export function coverageMatches(r: Coverage, w: Watched, now: number): boolean {
  return (
    w.cover.status === 'armed' &&
    r.address === w.address.toBase58() &&
    r.lifetime === coverLifetime(w) &&
    r.start === w.cover.windowStart &&
    r.end === w.cover.windowEnd &&
    r.deadline === proofDeadline(w.cover) &&
    r.at <= now &&
    now <= r.deadline
  );
}
