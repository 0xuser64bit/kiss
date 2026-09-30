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
  const look = async () => {
    const status = await connection
      .getSignatureStatuses([signature])
      .then((r) => r.value[0])
      .catch(() => null);
    if (status?.err) {
      throw Object.assign(
        new Error(`transaction ${signature} failed: ${JSON.stringify(status.err)}`),
        { error: status.err as TransactionError },
      );
    }
    return status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized';
  };
  for (;;) {
    if (await look()) return;
    const height = await connection.getBlockHeight('confirmed').catch(() => undefined);
    if (height !== undefined && height > lastValidBlockHeight) {
      if (await look()) return; // it may have landed just as the blockhash expired
      throw new Error(`transaction ${signature} expired before it was confirmed`);
    }
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
