'use client';

// Reads that pages poll go through one connection without web3.js's own retry on a 429: usePoll
// retries a failed read within 5 s, and a throttled browser that also retried every call five
// times (0.5 s, 1 s, 2 s, 4 s, 8 s) would only deepen its throttling. Transactions keep the wallet
// adapter's connection and its retries.
import {
  type CoverAccount,
  fetchCovers,
  fetchMakers,
  fetchVaultBalance,
  type MakerAccount,
} from '@kiss/sdk';
import { Connection, type PublicKey } from '@solana/web3.js';
import { DEPLOYMENT, RPC_URL, WS_URL } from './config';

export const readConnection = new Connection(RPC_URL, {
  commitment: 'confirmed',
  disableRetryOnRateLimit: true,
  wsEndpoint: WS_URL,
});

export interface Book {
  vault: bigint;
  makers: MakerAccount[];
  covers: Array<{ address: PublicKey; cover: CoverAccount }>;
}

let shared: { at: number; book: Promise<Book> } | undefined;

/**
 * Every cover, every maker and the vault, read once and shared by every part of the page that
 * asks within 10 s: the landing page's proof, latest touch and vault, the makers page.
 */
export function loadBook(): Promise<Book> {
  if (shared && Date.now() - shared.at < 10_000) return shared.book;
  const book = Promise.all([
    fetchVaultBalance(readConnection, DEPLOYMENT.programId),
    fetchMakers(readConnection, DEPLOYMENT.programId),
    fetchCovers(readConnection, DEPLOYMENT.programId),
  ]).then(([vault, makers, covers]) => ({ vault, makers, covers }));
  const entry = { at: Date.now(), book };
  shared = entry;
  // A failed read isn't kept: the next caller tries again.
  book.catch(() => {
    if (shared === entry) shared = undefined;
  });
  return book;
}

/** The newest cover a Pyth price tripped, from the shared read. */
export async function latestTripped() {
  const { covers } = await loadBook();
  return (
    covers
      .filter((c) => c.cover.status === 'tripped')
      .sort((a, b) => b.cover.tripPublishTime - a.cover.tripPublishTime)[0] ?? null
  );
}
