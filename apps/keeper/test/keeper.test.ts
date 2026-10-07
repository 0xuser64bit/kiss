import {
  CLOCK_SYSVAR,
  type CoverAccount,
  FEEDS,
  fetchCovers,
  fetchMakers,
  KISS_PROGRAM_ID,
  type PriceTick,
  readPushFeeds,
  vaultPda,
} from '@kiss/sdk';
import { type Connection, Keypair, type PublicKey } from '@solana/web3.js';
import { expect, it, vi } from 'vitest';
import { send } from '../src/chain.ts';
import { startKeeper } from '../src/keeper.ts';

vi.mock('@kiss/sdk', async (original) => ({
  ...(await original<typeof import('@kiss/sdk')>()),
  fetchCovers: vi.fn(),
  fetchMakers: vi.fn(),
  readPushFeeds: vi.fn(),
  watchPushFeeds: () => () => {},
}));
vi.mock('../src/chain.ts', async (original) => ({
  ...(await original<typeof import('../src/chain.ts')>()),
  send: vi.fn(),
}));

it('retries a still-valid push-feed proof after a transient failure without waiting for a new price', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_500_000);
  const keypair = Keypair.generate();
  const address = Keypair.generate().publicKey;
  const cover: CoverAccount = {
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
  };
  const tick: PriceTick = {
    feedId: cover.feedId,
    price: cover.barrier,
    conf: 1_000n,
    expo: cover.expo,
    publishTime: 1_500,
  };
  vi.mocked(fetchCovers).mockResolvedValue([{ address, cover }]);
  vi.mocked(fetchMakers).mockResolvedValue([]);
  vi.mocked(readPushFeeds).mockResolvedValue(new Map([[tick.feedId, tick]]));
  vi.mocked(send).mockRejectedValueOnce(new Error('RPC unavailable')).mockResolvedValue('proof');
  const clock = Buffer.alloc(40);
  clock.writeBigInt64LE(1_500n, 32);
  const vault = Buffer.alloc(165);
  vault.writeBigUInt64LE(cover.payout, 64);
  const connection = {
    onProgramAccountChange: () => 1,
    removeProgramAccountChangeListener: async () => {},
    getMultipleAccountsInfo: async (keys: PublicKey[]) =>
      keys.map((k) =>
        k.equals(CLOCK_SYSVAR)
          ? { data: clock }
          : k.equals(vaultPda(KISS_PROGRAM_ID))
            ? { data: vault }
            : k.equals(keypair.publicKey)
              ? { lamports: 1e9 }
              : null,
      ),
  } as unknown as Connection;
  const keeper = startKeeper({
    connection,
    deployment: { programId: KISS_PROGRAM_ID, usdcMint: Keypair.generate().publicKey },
    keypair,
    feeds: [cover.feedId],
    pollMs: 60_000,
    pushPollMs: 1_000,
    batch: 4,
    priorityMicroLamports: 0,
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), redact: (s) => s },
  });
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(keeper.health().watched).toBe(1);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(send).toHaveBeenCalledTimes(1); // The failure backoff still applies.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(keeper.health().lastProof?.signature).toBe('proof');
    expect(keeper.health().watched).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(send).toHaveBeenCalledTimes(2); // A paid cover is never submitted again.
  } finally {
    keeper.stop();
    vi.useRealTimers();
    vi.clearAllMocks();
  }
});
