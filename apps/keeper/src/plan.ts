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

/**
 * Sends `items` in batches of `size`. A batch fails as a whole if any one item fails (a cover
 * someone else already proved, say), so a failed batch is retried one item at a time: the others
 * keep their chance. `onError` hears only failures that remain alone.
 */
export async function sendInBatches<T>(
  items: readonly T[],
  size: number,
  send: (group: T[]) => Promise<void>,
  onError: (group: T[], error: unknown) => void,
): Promise<void> {
  for (const group of batches(items, size)) {
    try {
      await send(group);
    } catch (e) {
      if (group.length === 1) {
        onError(group, e);
        continue;
      }
      for (const item of group) {
        try {
          await send([item]);
        } catch (single) {
          onError([item], single);
        }
      }
    }
  }
}

/** An error that just means someone else got there first: the cover is no longer armed. */
export function isNotArmed(logs: readonly string[] | undefined, error: unknown): boolean {
  const text = `${JSON.stringify(error ?? '')} ${(logs ?? []).join('\n')}`;
  return /NotArmed|0x1785|"Custom":6021/.test(text);
}

/**
 * A proof that failed only because the price moved on before it landed (the keyless push-feed
 * race, PROTOCOL.md §9): the update no longer crosses or is no longer in the window. A race, not
 * a fault: the next tick is tried, and the sweep re-checks the second from history.
 */
export function isProofRace(logs: readonly string[] | undefined, error: unknown): boolean {
  const text = `${JSON.stringify(error ?? '')} ${(logs ?? []).join('\n')}`;
  return /NotCrossed|OutsideWindow|0x178[ad]|"Custom":60(26|29)/.test(text);
}

/**
 * The solvency check (vault ≥ Σ free + Σ armed payouts) reads the vault and the program's accounts
 * in separate calls, so a proof that lands between them looks like a shortfall once. Only a
 * shortfall seen in two consecutive checks counts.
 */
export function solvencyAfter(
  previousShortfall: boolean,
  vault: bigint,
  owed: bigint,
): { shortfall: boolean; solvent: boolean } {
  const shortfall = vault < owed;
  return { shortfall, solvent: !(shortfall && previousShortfall) };
}
