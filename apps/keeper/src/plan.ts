// Which covers a price update proves, and which are due for settlement: pure functions, so the
// keeper's decisions are unit-tested apart from the network.
import { type CoverAccount, type PriceTick, proofDeadline, provesTouch } from '@kiss/sdk';
import type { PublicKey } from '@solana/web3.js';

export interface Watched {
  address: PublicKey;
  cover: CoverAccount;
}

/** Covers `tick` trips, as fully verified, and that can still be proven at `now`. */
export function coversTrippedBy(
  tick: PriceTick,
  covers: Iterable<Watched>,
  now: number,
): Watched[] {
  const update = { ...tick, verification: { level: 'full' as const } };
  return [...covers].filter(
    (w) =>
      w.cover.status === 'armed' && now <= proofDeadline(w.cover) && provesTouch(update, w.cover),
  );
}

/** Armed covers whose grace ended more than `marginSecs` ago (PROTOCOL.md §9: 5 s). */
export function coversToSettle(covers: Iterable<Watched>, now: number, marginSecs = 5): Watched[] {
  return [...covers].filter(
    (w) => w.cover.status === 'armed' && now > proofDeadline(w.cover) + marginSecs,
  );
}

export function batches<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** An error that just means someone else got there first: the cover is no longer armed. */
export function isNotArmed(logs: readonly string[] | undefined, error: unknown): boolean {
  const text = `${JSON.stringify(error ?? '')} ${(logs ?? []).join('\n')}`;
  return /NotArmed|0x1785|"Custom":6021/.test(text);
}
