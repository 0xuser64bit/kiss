import { type CoverAccount, FEEDS, type HermesUpdate } from '@kiss/sdk';
import { Keypair } from '@solana/web3.js';
import type { Watched } from '../src/plan.ts';

export const cover = (over: Partial<CoverAccount> = {}): Watched => ({
  address: Keypair.generate().publicKey,
  cover: {
    maker: Keypair.generate().publicKey,
    buyer: Keypair.generate().publicKey,
    feedId: FEEDS['SOL/USD'],
    direction: 'down',
    barrier: 18_300_000_000n,
    expo: -8,
    windowStart: 1_000,
    windowEnd: 2_000,
    graceSecs: 600,
    maxConfBps: 50,
    payout: 10_000_000n,
    premium: 100_000n,
    nonce: 1n,
    status: 'armed',
    tripPrice: 0n,
    tripConf: 0n,
    tripPublishTime: 0,
    bump: 255,
    ...over,
  },
});

/** Synthetic complete signed-history responses for injected-I/O tests. */
export const history =
  (at: Record<number, bigint> = {}, price = 18_400_000_000n) =>
  async (feedId: string, from: number, seconds: number): Promise<HermesUpdate[]> =>
    Array.from({ length: seconds }, (_, i) => ({
      ticks: [
        { feedId, price: at[from + i] ?? price, conf: 1_000n, expo: -8, publishTime: from + i },
      ],
      data: [`update@${from + i}`],
    }));
