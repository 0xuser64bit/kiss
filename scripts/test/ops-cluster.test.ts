import type { Connection } from '@solana/web3.js';
import { expect, it } from 'vitest';
import { clusterKind, DEVNET_GENESIS, MAINNET_GENESIS } from '../ops.ts';

// A stub Connection: only getGenesisHash matters here, and it never leaves the process.
const conn = (hash: string | Error) =>
  ({
    getGenesisHash: async () => {
      if (hash instanceof Error) throw hash;
      return hash;
    },
  }) as unknown as Connection;

it('identifies the cluster by genesis hash, never by URL host', async () => {
  expect(await clusterKind(conn(DEVNET_GENESIS))).toBe('devnet');
  expect(await clusterKind(conn(MAINNET_GENESIS))).toBe('mainnet');
  // Anything else (a local validator, a surfnet) is "local" for confirmation purposes.
  expect(await clusterKind(conn('11111111111111111111111111111111'))).toBe('local');
});

it('returns null, not a guess, when the genesis hash is unavailable', async () => {
  expect(await clusterKind(conn(new Error('RPC down')))).toBeNull();
});
