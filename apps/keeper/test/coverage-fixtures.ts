import { type CoverAccount, FEEDS, KISS_PROGRAM_ID } from '@kiss/sdk';
import { Keypair } from '@solana/web3.js';
import type { Watched } from '../src/plan.ts';

export const scope = {
  genesis: Keypair.generate().publicKey.toBase58(),
  programId: KISS_PROGRAM_ID.toBase58(),
  usdcMint: Keypair.generate().publicKey.toBase58(),
};
export function watched(over: Partial<CoverAccount> = {}): Watched {
  return {
    address: Keypair.generate().publicKey,
    cover: {
      maker: Keypair.generate().publicKey,
      buyer: Keypair.generate().publicKey,
      feedId: FEEDS['SOL/USD'],
      direction: 'down',
      barrier: 100n,
      expo: -8,
      windowStart: 1_000,
      windowEnd: 87_399,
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
  };
}
