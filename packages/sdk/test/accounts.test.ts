import { Connection, Keypair } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import {
  ByteWriter,
  COVER_OFFSETS,
  DISCRIMINATORS,
  decodeConfig,
  decodeCover,
  decodeMaker,
  fetchVaultBalance,
  fromHex,
  proofDeadline,
  toBase58,
} from '../src/index.ts';

const key = () => Keypair.generate().publicKey;

describe('account decoders (PROTOCOL.md §3)', () => {
  it('decodes a Config at the spec offsets', () => {
    const [admin, mint, vault] = [key(), key(), key()];
    const data = new ByteWriter(125)
      .raw(DISCRIMINATORS.Config)
      .raw(admin.toBytes())
      .raw(mint.toBytes())
      .raw(vault.toBytes())
      .u64(1_000_000_000n)
      .u16(50)
      .u32(3)
      .u32(600)
      .u8(1)
      .u8(254)
      .u8(253)
      .done();
    expect(data[122]).toBe(1); // paused at 122
    const config = decodeConfig(data);
    expect(config.admin.equals(admin)).toBe(true);
    expect(config.usdcMint.equals(mint)).toBe(true);
    expect(config.vault.equals(vault)).toBe(true);
    expect(config).toMatchObject({
      maxPayout: 1_000_000_000n,
      maxConfBps: 50,
      startDelaySecs: 3,
      graceSecs: 600,
      paused: true,
      bump: 254,
      vaultBump: 253,
    });
  });

  it('decodes a Maker', () => {
    const authority = key();
    const data = new ByteWriter(49)
      .raw(DISCRIMINATORS.Maker)
      .raw(authority.toBytes())
      .u64(250_000_000n)
      .u8(255)
      .done();
    const maker = decodeMaker(data);
    expect(maker.authority.equals(authority)).toBe(true);
    expect(maker.free).toBe(250_000_000n);
  });

  it('decodes a Cover, with the memcmp fields where the keeper filters', () => {
    const [maker, buyer] = [key(), key()];
    const feed = fromHex('ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d');
    const data = new ByteWriter(189)
      .raw(DISCRIMINATORS.Cover)
      .raw(maker.toBytes())
      .raw(buyer.toBytes())
      .raw(feed)
      .u8(1)
      .i64(18_320_000_000n)
      .i32(-8)
      .i64(1_790_000_003n)
      .i64(1_790_003_600n)
      .u32(600)
      .u16(50)
      .u64(100_000_000n)
      .u64(522_238n)
      .u64(42n)
      .u8(1)
      .i64(18_319_000_000n)
      .u64(1_000n)
      .i64(1_790_000_100n)
      .u8(250)
      .done();
    expect(data.subarray(COVER_OFFSETS.maker, COVER_OFFSETS.maker + 32)).toEqual(maker.toBytes());
    expect(data.subarray(COVER_OFFSETS.buyer, COVER_OFFSETS.buyer + 32)).toEqual(buyer.toBytes());
    expect(data.subarray(COVER_OFFSETS.feedId, COVER_OFFSETS.feedId + 32)).toEqual(feed);
    expect(data[COVER_OFFSETS.status]).toBe(1);
    const cover = decodeCover(data);
    expect(cover).toMatchObject({
      feedId: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
      direction: 'up',
      barrier: 18_320_000_000n,
      expo: -8,
      windowStart: 1_790_000_003,
      windowEnd: 1_790_003_600,
      graceSecs: 600,
      maxConfBps: 50,
      payout: 100_000_000n,
      premium: 522_238n,
      nonce: 42n,
      status: 'tripped',
      tripPrice: 18_319_000_000n,
      tripConf: 1_000n,
      tripPublishTime: 1_790_000_100,
      bump: 250,
    });
    expect(proofDeadline(cover)).toBe(1_790_004_200);
  });

  it('rejects the wrong size, discriminator or status', () => {
    expect(() => decodeMaker(new Uint8Array(48))).toThrow(RangeError);
    const wrong = new Uint8Array(49);
    expect(() => decodeMaker(wrong)).toThrow(/not a Maker/);
    const cover = new Uint8Array(189);
    cover.set(DISCRIMINATORS.Cover);
    cover[COVER_OFFSETS.status] = 3;
    expect(() => decodeCover(cover)).toThrow(/status/);
  });

  it('encodes memcmp bytes in base58', () => {
    expect(toBase58(Uint8Array.of(0))).toBe('1');
    expect(toBase58(Uint8Array.of(1))).toBe('2');
    expect(toBase58(new Uint8Array(32).fill(0x11))).toBe(
      '29d2S7vB453rNYFdR5Ycwt7y9haRT5fwVwL9zTmBhfV2',
    );
  });
});

describe('fetchVaultBalance', () => {
  it('fails a missing vault instead of reporting a balanced zero', async () => {
    const connection = new Connection('http://127.0.0.1:8899');
    vi.spyOn(connection, 'getAccountInfo').mockResolvedValue(null);
    await expect(fetchVaultBalance(connection, key())).rejects.toThrow(/vault account not found/);
  });
});
