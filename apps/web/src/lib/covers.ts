'use client';

import {
  type CoverAccount,
  type CoverHistory,
  type CoverTransaction,
  coverFromTransactions,
  coverTransactionLogs,
  DISCRIMINATORS,
  type FeedSymbol,
  feedSymbol,
  fixedToNumber,
  type PriceTick,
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

/** The latest lifetime's proof, not a proof from an earlier use of this PDA. */
export async function findProof(
  connection: Connection,
  programId: PublicKey,
  cover: PublicKey,
  expected?: CoverAccount,
): Promise<ProofRecord | null> {
  const { history, proof } = await readLifetime(connection, cover, programId);
  if (expected) {
    const current = history?.cover;
    if (
      !current?.maker.equals(expected.maker) ||
      !current.buyer.equals(expected.buyer) ||
      current.nonce !== expected.nonce ||
      current.windowStart !== expected.windowStart ||
      current.windowEnd !== expected.windowEnd ||
      current.feedId !== expected.feedId ||
      current.direction !== expected.direction ||
      current.barrier !== expected.barrier ||
      current.expo !== expected.expo ||
      current.payout !== expected.payout ||
      current.premium !== expected.premium ||
      current.status !== expected.status ||
      current.tripPrice !== expected.tripPrice ||
      current.tripConf !== expected.tripConf ||
      current.tripPublishTime !== expected.tripPublishTime
    )
      throw new Error('Cover history unavailable for this lifetime; retry the cover read.');
  }
  return proof;
}

/**
 * A cover whose buyer closed it (ADR 0017), rebuilt from its transactions: the fill's signed quote
 * and the program's log lines. Null only after exhausting available unrelated history; incomplete
 * reads and exhausted scan budgets throw, so callers must not present them as a missing cover.
 */
export async function loadCoverHistory(
  connection: Connection,
  cover: PublicKey,
  programId: PublicKey,
): Promise<CoverHistory | null> {
  return (await readLifetime(connection, cover, programId)).history;
}

async function readLifetime(
  connection: Connection,
  cover: PublicKey,
  programId: PublicKey,
): Promise<{ history: CoverHistory | null; proof: ProofRecord | null }> {
  const pageSize = 25;
  const maxMentions = 200;
  const txs: CoverTransaction[] = [];
  const proofs = new Map<string, ProofRecord>();
  const seen = new Set<string>();
  let before: string | undefined;
  let previousSlot = Infinity;
  let eventSlot = Infinity;
  const tag = (event: string) => `Program log: ${event} cover=${cover.toBase58()}`;
  for (let scanned = 0; scanned < maxMentions; scanned += pageSize) {
    const signatures = await connection.getSignaturesForAddress(
      cover,
      { limit: pageSize, before },
      'confirmed',
    );
    if (signatures.length > pageSize) throw new Error('Cover history unavailable: oversized page.');
    for (const s of signatures) {
      if (seen.has(s.signature) || s.slot > previousSlot)
        throw new Error('Cover history order is incomplete or ambiguous.');
      seen.add(s.signature);
      previousSlot = s.slot;
      if (s.err) continue;
      const tx = await connection.getTransaction(s.signature, {
        maxSupportedTransactionVersion: 0,
        commitment: 'confirmed',
      });
      if (!tx?.meta?.logMessages || tx.meta.err || tx.slot !== s.slot)
        throw new Error('Cover history unavailable: a transaction could not be read.');
      // Decode before filtering: omitted lifecycle logs are unavailable evidence, not noise.
      const keys = tx.transaction.message.getAccountKeys({
        accountKeysFromLookups: tx.meta.loadedAddresses,
      });
      const instructions = tx.transaction.message.compiledInstructions.map((ix) => ({
        programId: keys.get(ix.programIdIndex),
        accounts: ix.accountKeyIndexes.map((i) => keys.get(i)),
        data: ix.data,
      }));
      const record: CoverTransaction = {
        signature: s.signature,
        logs: tx.meta.logMessages,
        instructions,
      };
      const logs = coverTransactionLogs(cover, record, programId);
      if (!logs) throw new Error('Cover history unavailable: incomplete transaction logs.');
      const matches = (event: string) =>
        logs.some((line) => line === tag(event) || line.startsWith(`${tag(event)} `));
      if (!['fill', 'tripped', 'expired', 'closed'].some(matches)) continue;
      // RPC signatures do not establish intra-slot execution order. Fail closed on tied events.
      if (s.slot === eventSlot)
        throw new Error('Cover history order is ambiguous within one slot.');
      eventSlot = s.slot;
      txs.push(record);
      if (matches('tripped')) {
        const updates = instructions.filter(
          (ix) =>
            ix.programId?.equals(programId) &&
            toHex(ix.data.subarray(0, 8)) === toHex(DISCRIMINATORS.proveTouch) &&
            ix.accounts[0]?.equals(cover),
        );
        proofs.set(s.signature, {
          signature: s.signature,
          slot: s.slot,
          priceUpdate: updates.length === 1 ? updates[0]?.accounts[1]?.toBase58() : undefined,
        });
      }
      if (matches('fill')) {
        const history = coverFromTransactions(cover, txs, programId);
        if (!history) throw new Error('Cover history incomplete or ambiguous at the latest fill.');
        return { history, proof: history.proof ? (proofs.get(history.proof) ?? null) : null };
      }
    }
    if (signatures.length < pageSize) {
      if (txs.length) throw new Error('Cover history incomplete: its latest fill is unavailable.');
      return { history: null, proof: null };
    }
    before = signatures.at(-1)?.signature;
  }
  throw new Error('Cover history incomplete: the bounded scan limit was reached.');
}
