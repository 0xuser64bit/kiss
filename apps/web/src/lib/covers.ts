'use client';

import {
  type CoverAccount,
  type CoverHistory,
  type CoverTransaction,
  coverFromTransactions,
  DISCRIMINATORS,
  type FeedSymbol,
  feedSymbol,
  fixedToNumber,
  type PriceTick,
  programLogs,
  proofDeadline,
  provesTouch,
  toHex,
} from '@kiss/sdk';
import type { Connection, PublicKey } from '@solana/web3.js';

export const feedName = (feedId: string): FeedSymbol | 'unknown feed' =>
  feedSymbol(feedId) ?? 'unknown feed';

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
    if (
      !tx?.meta?.logMessages ||
      !programLogs(tx.meta.logMessages, programId).some((l) =>
        l.startsWith(`Program log: ${needle} `),
      )
    )
      continue;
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

/**
 * A cover whose buyer closed it (ADR 0017), rebuilt from its transactions: the fill's signed quote
 * and the program's log lines. Null when its history holds no fill.
 */
export async function loadCoverHistory(
  connection: Connection,
  cover: PublicKey,
  programId: PublicKey,
): Promise<CoverHistory | null> {
  const signatures = await connection.getSignaturesForAddress(cover, { limit: 25 }, 'confirmed');
  const txs: CoverTransaction[] = [];
  for (const s of signatures) {
    if (s.err) continue;
    const tx = await connection.getTransaction(s.signature, {
      maxSupportedTransactionVersion: 0,
      commitment: 'confirmed',
    });
    if (!tx?.meta?.logMessages) continue;
    const keys = tx.transaction.message.getAccountKeys({
      accountKeysFromLookups: tx.meta.loadedAddresses,
    });
    txs.push({
      signature: s.signature,
      logs: tx.meta.logMessages,
      instructions: tx.transaction.message.compiledInstructions.map((ix) => ({
        programId: keys.get(ix.programIdIndex),
        accounts: ix.accountKeyIndexes.map((i) => keys.get(i)),
        data: ix.data,
      })),
    });
  }
  return coverFromTransactions(cover, txs, programId);
}
