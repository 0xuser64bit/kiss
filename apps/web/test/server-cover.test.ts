import { PublicKey } from '@solana/web3.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../src/server/chain.ts', () => ({ chain: { getAccountInfo: rpc } }));
let readCover: typeof import('../src/server/cover.ts').readCover;
let now = 0;
const address = (n: number) => {
  const bytes = new Uint8Array(32);
  new DataView(bytes.buffer).setUint32(0, n);
  return new PublicKey(bytes).toBase58();
};
beforeEach(async () => {
  vi.resetModules();
  rpc.mockReset().mockResolvedValue(null);
  now = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  ({ readCover } = await import('../src/server/cover.ts'));
});
afterEach(() => vi.restoreAllMocks());

it('caps distinct concurrent metadata reads before starting upstream work', async () => {
  const values = await Promise.all(Array.from({ length: 100 }, (_, n) => readCover(address(n))));
  expect(values.every((v) => v === null)).toBe(true);
  expect(rpc).toHaveBeenCalledTimes(4);
});

it('coalesces identical in-flight reads and caches misses until the TTL boundary', async () => {
  await Promise.all(Array.from({ length: 20 }, () => readCover(address(1))));
  expect(rpc).toHaveBeenCalledTimes(1);
  now = 4_999;
  expect(await readCover(address(1))).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
  now = 5_000;
  expect(await readCover(address(1))).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('caps sequential uncached reads across callers and refills only with time', async () => {
  for (let n = 0; n < 20; n++) await readCover(address(n));
  expect(rpc).toHaveBeenCalledTimes(12);
  now = 499;
  await readCover(address(20));
  expect(rpc).toHaveBeenCalledTimes(12);
  now = 500;
  await readCover(address(20));
  expect(rpc).toHaveBeenCalledTimes(13);
});

it('releases failed work without caching failure or spending quota on malformed addresses', async () => {
  rpc.mockRejectedValue(new Error('synthetic RPC failure'));
  await Promise.all(Array.from({ length: 4 }, (_, n) => readCover(address(n))));
  rpc.mockResolvedValue(null);
  await Promise.all(Array.from({ length: 4 }, (_, n) => readCover(address(n))));
  expect(rpc).toHaveBeenCalledTimes(8);
  expect(await readCover('invalid')).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(8);
});
