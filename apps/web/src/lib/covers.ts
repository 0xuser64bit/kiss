'use client';

import {
  type CoverAccount,
  DISCRIMINATORS,
  FEEDS,
  type FeedSymbol,
  fixedToNumber,
  type PriceTick,
  proofDeadline,
  provesTouch,
  toHex,
} from '@kiss/sdk';
import type { Connection, PublicKey } from '@solana/web3.js';

export function feedName(feedId: string): FeedSymbol | 'unknown feed' {
  return (Object.keys(FEEDS) as FeedSymbol[]).find((s) => FEEDS[s] === feedId) ?? 'unknown feed';
}

export const coverPrice = (c: CoverAccount, v: bigint) => fixedToNumber(v, c.expo);

/** Where a cover is in its life, in the chain's time. */
export function phase(
  c: CoverAccount,
  now: number,
): 'pending' | 'open' | 'grace' | 'settleable' | 'tripped' | 'expired' {
  if (c.status === 'tripped') return 'tripped';
  if (c.status === 'expired') return 'expired';
  if (now < c.windowStart) return 'pending';
  if (now <= c.windowEnd) return 'open';
  if (now <= proofDeadline(c)) return 'grace';
  return 'settleable';
}

/**
 * Why a fully verified update of the cover's feed doesn't prove it, or undefined when it does.
 * The verdict is `provesTouch`, the SDK's copy of prove_touch's rules; this only words it.
 */
export function proofGap(tick: PriceTick, c: CoverAccount): string | undefined {
  if (provesTouch({ ...tick, verification: { level: 'full' } }, c)) return undefined;
  if (tick.publishTime < c.windowStart) return 'it was published before the window opened';
  if (tick.publishTime > c.windowEnd) return 'it was published after the window closed';
  const crossed = c.direction === 'down' ? tick.price <= c.barrier : tick.price >= c.barrier;
  return crossed
    ? 'its confidence band is wider than the cover allows'
    : 'it doesn’t reach the trigger';
}

export interface ProofRecord {
  signature: string;
  priceUpdate: string | undefined;
  slot: number;
}

/** The transaction that proved a tripped cover, found from its own history and log line. */
export async function findProof(
  connection: Connection,
  programId: PublicKey,
  cover: PublicKey,
): Promise<ProofRecord | null> {
  const signatures = await connection.getSignaturesForAddress(cover, { limit: 25 }, 'confirmed');
  const needle = `tripped cover=${cover.toBase58()}`;
  for (const s of signatures) {
    if (s.err) continue;
    const tx = await connection.getTransaction(s.signature, {
      maxSupportedTransactionVersion: 0,
      commitment: 'confirmed',
    });
    if (!tx?.meta?.logMessages?.some((l) => l.includes(needle))) continue;
    const keys = tx.transaction.message.getAccountKeys({
      accountKeysFromLookups: tx.meta.loadedAddresses,
    });
    const proveTouch = toHex(DISCRIMINATORS.proveTouch);
    let priceUpdate: string | undefined;
    for (const ix of tx.transaction.message.compiledInstructions) {
      const program = keys.get(ix.programIdIndex);
      if (!program?.equals(programId) || toHex(ix.data.subarray(0, 8)) !== proveTouch) continue;
      const accounts = ix.accountKeyIndexes.map((i) => keys.get(i)?.toBase58());
      if (accounts[0] === cover.toBase58()) priceUpdate = accounts[1];
    }
    return { signature: s.signature, priceUpdate, slot: s.slot };
  }
  return null;
}
