import type { Connection, TransactionError } from '@solana/web3.js';

/**
 * Waits until `signature` is confirmed (or finalized), and throws its error if it failed or if its
 * blockhash expired first. RPC errors in between are ridden out.
 *
 * Instead of `connection.confirmTransaction`: web3.js 1.99 checks the status there in a detached
 * promise, so one RPC error (a 429 from a throttled endpoint) becomes an unhandled rejection, which
 * ends a Node process, the keeper included.
 */
export async function confirmSignature(
  connection: Connection,
  signature: string,
  lastValidBlockHeight: number,
  { everyMs = 1_000 }: { everyMs?: number } = {},
): Promise<void> {
  const look = async (searchTransactionHistory = false) => {
    const status = await connection
      .getSignatureStatuses([signature], { searchTransactionHistory })
      .then((r) => r.value[0])
      .catch(() => undefined);
    if (status === undefined) return undefined;
    if (status === null) return false;
    if (status?.err) {
      throw Object.assign(
        new Error(`transaction ${signature} failed: ${JSON.stringify(status.err)}`),
        { error: status.err as TransactionError },
      );
    }
    if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') {
      return true;
    }
    // Already processed: its execution may still reach the requested commitment.
    return undefined;
  };
  for (;;) {
    if (await look()) return;
    const height = await connection.getBlockHeight('confirmed').catch(() => undefined);
    if (height !== undefined && height > lastValidBlockHeight) {
      // A confirmed transaction may have left the recent-status cache. A failed read says
      // nothing about its outcome: keep polling rather than telling a charged buyer to retry.
      const final = await look(true);
      if (final) return;
      if (final === false) {
        throw new Error(`transaction ${signature} expired before it was confirmed`);
      }
    }
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
