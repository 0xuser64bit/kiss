import type { Connection } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { confirmSignature } from '../src/index.ts';

/** A connection whose status and block-height answers are scripted, one per call. */
function scripted(statuses: unknown[], heights: unknown[]): Connection {
  const next = (list: unknown[]) => {
    const v = list.length > 1 ? list.shift() : list[0];
    return v instanceof Error ? Promise.reject(v) : Promise.resolve(v);
  };
  return {
    getSignatureStatuses: () => next(statuses).then((s) => ({ value: [s] })),
    getBlockHeight: () => next(heights),
  } as unknown as Connection;
}

const throttled = new Error('429 Too Many Requests');
const opts = { everyMs: 1 };

describe('confirmSignature', () => {
  it('waits for the commitment, riding out RPC errors', async () => {
    const c = scripted(
      [
        throttled,
        null,
        { confirmationStatus: 'processed', err: null },
        throttled,
        { confirmationStatus: 'confirmed', err: null },
      ],
      [100],
    );
    await expect(confirmSignature(c, 'sig', 200, opts)).resolves.toBeUndefined();
  });

  it('throws the transaction error', async () => {
    const c = scripted(
      [{ confirmationStatus: 'confirmed', err: { InstructionError: [0, { Custom: 6021 }] } }],
      [100],
    );
    await expect(confirmSignature(c, 'sig', 200, opts)).rejects.toMatchObject({
      message: expect.stringContaining('6021'),
      error: { InstructionError: [0, { Custom: 6021 }] },
    });
  });

  it('gives up once the blockhash has expired, after one last look', async () => {
    const c = scripted([null], [150, throttled, 201]);
    await expect(confirmSignature(c, 'sig', 200, opts)).rejects.toThrow(/expired/);
    // It landed as the blockhash expired: the last look finds it.
    const late = scripted([null, { confirmationStatus: 'finalized', err: null }], [201]);
    await expect(confirmSignature(late, 'sig', 200, opts)).resolves.toBeUndefined();
  });

  it('does not mistake a failed final status read for an expired transaction', async () => {
    const c = scripted([null, throttled, { confirmationStatus: 'confirmed', err: null }], [201]);
    await expect(confirmSignature(c, 'sig', 200, opts)).resolves.toBeUndefined();
  });

  it('keeps waiting for a transaction already processed when its blockhash expires', async () => {
    const c = scripted(
      [
        null,
        { confirmationStatus: 'processed', err: null },
        { confirmationStatus: 'confirmed', err: null },
      ],
      [201],
    );
    await expect(confirmSignature(c, 'sig', 200, opts)).resolves.toBeUndefined();
  });

  it('searches history before declaring a transaction expired', async () => {
    const c = {
      getSignatureStatuses: async (
        _signatures: string[],
        config?: { searchTransactionHistory: boolean },
      ) => ({
        value: [
          config?.searchTransactionHistory ? { confirmationStatus: 'finalized', err: null } : null,
        ],
      }),
      getBlockHeight: async () => 201,
    } as unknown as Connection;
    await expect(confirmSignature(c, 'sig', 200, opts)).resolves.toBeUndefined();
  });
});
