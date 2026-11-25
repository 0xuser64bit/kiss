import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ByteWriter,
  CLOCK_SYSVAR,
  DISCRIMINATORS,
  fetchCovers,
  fetchMakers,
  fromHex,
  type HermesUpdate,
  KISS_PROGRAM_ID,
  readPushFeeds,
  streamHermes,
  vaultPda,
} from '@kiss/sdk';
import { type Connection, type KeyedAccountInfo, Keypair, type PublicKey } from '@solana/web3.js';
import { afterEach, expect, it, vi } from 'vitest';
import { createCoverageStore } from '../src/checkpoint.ts';
import { coverLifetime } from '../src/coverage.ts';
import { startKeeper } from '../src/keeper.ts';
import type { Watched } from '../src/plan.ts';
import { postAndProve } from '../src/pyth-post.ts';
import { scope, watched } from './coverage-fixtures.ts';

vi.mock('@kiss/sdk', async (original) => ({
  ...(await original<typeof import('@kiss/sdk')>()),
  fetchCovers: vi.fn(),
  fetchMakers: vi.fn(),
  readPushFeeds: vi.fn(),
  streamHermes: vi.fn(),
  watchPushFeeds: () => () => {},
}));
vi.mock('../src/pyth-post.ts', async (original) => ({
  ...(await original<typeof import('../src/pyth-post.ts')>()),
  postAndProve: vi.fn(),
  receiverFor: () => ({}),
}));
vi.mock('../src/chain.ts', async (original) => ({
  ...(await original<typeof import('../src/chain.ts')>()),
  send: vi.fn(async () => 'settled'),
}));

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
async function fixture(windowEnd = 2_000, pollMs = 60_000) {
  vi.useFakeTimers();
  vi.setSystemTime(1_950_000);
  const w = watched({ windowEnd });
  const keypair = Keypair.generate();
  const dir = fs.mkdtempSync(join(tmpdir(), 'kiss-keeper-state-'));
  dirs.push(dir);
  const store = createCoverageStore(dir, scope);
  await store.save(
    [
      {
        address: w.address.toBase58(),
        lifetime: coverLifetime(w),
        start: 1_000,
        end: windowEnd,
        deadline: windowEnd + 600,
        frontier: 1_900,
        gaps: [],
        at: 1_950,
      },
    ],
    1_950,
  );
  vi.mocked(fetchCovers).mockResolvedValue([{ ...w }]);
  vi.mocked(fetchMakers).mockResolvedValue([]);
  vi.mocked(readPushFeeds).mockResolvedValue(new Map());
  let onUpdate: (u: HermesUpdate) => void = () => {};
  vi.mocked(streamHermes).mockImplementation(async (_h, _f, cb) => {
    onUpdate = cb;
  });
  const clock = Buffer.alloc(40);
  clock.writeBigInt64LE(1_950n, 32);
  const vault = Buffer.alloc(165);
  vault.writeBigUInt64LE(w.cover.payout, 64);
  let notify: (v: KeyedAccountInfo) => void = () => {};
  const connection = {
    onProgramAccountChange: (_program: PublicKey, cb: typeof notify) => {
      notify = cb;
      return 1;
    },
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
    feeds: [w.cover.feedId],
    pollMs,
    pushPollMs: 60_000,
    batch: 4,
    priorityMicroLamports: 0,
    hermes: { baseUrl: 'http://unused', apiKey: 'local' },
    benchmarks: { baseUrl: 'http://unused', apiKey: 'local' },
    coverage: store,
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), redact: (s) => s },
  });
  await vi.advanceTimersByTimeAsync(0);
  return {
    w,
    keeper,
    store,
    dir,
    clock,
    announce: (x: Watched) => {
      const c = x.cover;
      const data = new ByteWriter(189)
        .raw(DISCRIMINATORS.Cover)
        .raw(c.maker.toBytes())
        .raw(c.buyer.toBytes())
        .raw(fromHex(c.feedId))
        .u8(c.direction === 'up' ? 1 : 0)
        .i64(c.barrier)
        .i32(c.expo)
        .i64(BigInt(c.windowStart))
        .i64(BigInt(c.windowEnd))
        .u32(c.graceSecs)
        .u16(c.maxConfBps)
        .u64(c.payout)
        .u64(c.premium)
        .u64(c.nonce)
        .u8(0)
        .i64(0n)
        .u64(0n)
        .i64(0n)
        .u8(c.bump)
        .done();
      notify({
        accountId: x.address,
        accountInfo: {
          data: Buffer.from(data),
          executable: false,
          owner: KISS_PROGRAM_ID,
          lamports: 1,
          rentEpoch: 0,
        },
      });
    },
    tick: () =>
      onUpdate({
        ticks: [{ feedId: w.cover.feedId, price: 99n, conf: 0n, expo: -8, publishTime: 1_850 }],
        data: ['cHJpY2U='],
      }),
  };
}

it('durably reopens a late crossing before asynchronous proof starts', async () => {
  const h = await fixture();
  let finish: (x: string[]) => void = () => {};
  vi.mocked(postAndProve).mockImplementation(() => {
    expect(createCoverageStore(h.dir, scope).restore(h.w, 1_951)?.gaps).toEqual([[1_850, 1_850]]);
    return new Promise((r) => {
      finish = r;
    });
  });
  try {
    h.tick();
    expect(createCoverageStore(h.dir, scope).restore(h.w, 1_951)?.gaps).toEqual([[1_850, 1_850]]);
    finish(['proof']);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.keeper.health().lastProof?.signature).toBe('proof');
  } finally {
    await h.keeper.stop();
  }
});

it('does not replace an announced same-PDA refill with a delayed older Armed poll', async () => {
  const h = await fixture(2_000, 1_000);
  const refill = { ...h.w, cover: { ...h.w.cover, windowStart: 2_700, windowEnd: 3_300 } };
  let finish: (x: Watched[]) => void = () => {};
  vi.mocked(fetchCovers).mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  h.clock.writeBigInt64LE(2_750n, 32);
  vi.setSystemTime(2_750_000);
  try {
    vi.advanceTimersByTime(1_000); // interval returns the deliberately pending RPC promise
    h.announce(refill); // actual account bytes, same maker/buyer/nonce/address, later window
    finish([h.w]);
    await vi.advanceTimersByTimeAsync(0);
    await h.keeper.stop();
    expect(createCoverageStore(h.dir, scope).restore(refill, 2_750)?.lifetime).toBe(
      coverLifetime(refill),
    );
  } finally {
    finish([h.w]);
    await h.keeper.stop();
  }
});

it('fails health on persistence failure while continuing best-effort proofs', async () => {
  const h = await fixture();
  const original = fs.fsyncSync;
  vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {
    throw new Error('disk unavailable');
  });
  vi.mocked(postAndProve).mockResolvedValue(['proof']);
  try {
    h.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.keeper.health().ok).toBe(false);
    expect(h.keeper.health().lastProof?.signature).toBe('proof');
  } finally {
    fs.fsyncSync = original;
    await h.keeper.stop();
  }
});

it('saves on graceful shutdown and exposes matching restored coverage', async () => {
  const h = await fixture();
  expect(h.keeper.health().sweep?.persistence.restored).toBe(1);
  expect(h.keeper.health().sweep?.recovery.atRisk).toBe(0);
  await h.keeper.stop();
  expect(createCoverageStore(h.dir, scope).health(1_950).ok).toBe(true);
});

it('reports insufficient recovery slack without skipping the busy cover', async () => {
  const h = await fixture();
  let finish: (x: string[]) => void = () => {};
  vi.mocked(postAndProve).mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  try {
    h.tick();
    vi.setSystemTime(2_550_000);
    // Only50s remain, but the outage and proof reserves alone require120s.
    expect(h.keeper.health().sweep?.recovery.atRisk).toBe(1);
    expect(h.keeper.health().ok).toBe(false);
  } finally {
    finish(['proof']);
    await h.keeper.stop();
  }
});
