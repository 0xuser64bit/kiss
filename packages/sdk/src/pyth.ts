import { PublicKey } from '@solana/web3.js';
import { ByteReader, ByteWriter, bytesEqual, fromHex, toHex } from './bytes.ts';
import { ACCOUNT_SIZE, DISCRIMINATORS } from './constants.ts';

/** ADR 0008: the program checks `PriceUpdateV2` ownership against one receiver flavour. */
export type ReceiverFlavour = 'pro-compatible' | 'legacy';

export const PYTH_RECEIVER: Record<ReceiverFlavour, PublicKey> = {
  'pro-compatible': new PublicKey('rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp'),
  legacy: new PublicKey('rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ'),
};

export const PYTH_PUSH_ORACLE: Record<ReceiverFlavour, PublicKey> = {
  'pro-compatible': new PublicKey('pyt2F414BA6dPttK6RddPZUdHfapoBN24GL5wbrPCou'),
  legacy: new PublicKey('pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT'),
};

/** The flavour the kiss program is built with (programs/kiss/Cargo.toml). */
export const KISS_RECEIVER_FLAVOUR: ReceiverFlavour = 'pro-compatible';

/**
 * Pyth Core feeds Kiss quotes, the three markets Jupiter Perps trades (RESEARCH.md §1). All have
 * exponent −8, and each has a fully verified pro-compatible push feed on devnet and mainnet.
 */
export const FEEDS = {
  'SOL/USD': '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
  'ETH/USD': '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace',
  'BTC/USD': '0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
} as const;
export type FeedSymbol = keyof typeof FEEDS;
export const FEED_EXPO = -8;

export function feedSymbol(feedId: string): FeedSymbol | undefined {
  const id = feedId.toLowerCase();
  return (Object.keys(FEEDS) as FeedSymbol[]).find((s) => FEEDS[s] === id);
}

/**
 * The sponsored push-feed account Pyth keeps updated for a feed: PDA `[shard u16 LE, feed id]`
 * of the push oracle. Cadence is per feed, not per flavour: on mainnet the pro-compatible SOL/USD
 * and BTC/USD feeds update every few seconds, but ETH/USD only every ~255 s; on devnet all of them
 * every ~5 minutes (RESEARCH.md §1, measured 27 Sep and 8 Dec 2026).
 */
export function pushFeedAddress(
  feedId: string,
  flavour: ReceiverFlavour = KISS_RECEIVER_FLAVOUR,
  shard = 0,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [new ByteWriter(2).u16(shard).done(), fromHex(feedId)],
    PYTH_PUSH_ORACLE[flavour],
  )[0];
}

/** A decoded `PriceUpdateV2` account (RESEARCH.md §1). */
export interface PriceUpdate {
  writeAuthority: PublicKey;
  /** `Full`, or `Partial` with the number of signatures checked. */
  verification: { level: 'full' } | { level: 'partial'; signatures: number };
  feedId: string;
  price: bigint;
  conf: bigint;
  expo: number;
  publishTime: number;
  prevPublishTime: number;
  emaPrice: bigint;
  emaConf: bigint;
  postedSlot: bigint;
}

export function decodePriceUpdate(data: Uint8Array): PriceUpdate {
  if (data.length < ACCOUNT_SIZE.PriceUpdateV2 - 1) throw new RangeError('not a PriceUpdateV2');
  if (!bytesEqual(data.subarray(0, 8), DISCRIMINATORS.PriceUpdateV2)) {
    throw new RangeError('not a PriceUpdateV2');
  }
  const r = new ByteReader(data, 8);
  const writeAuthority = new PublicKey(r.raw(32));
  const tag = r.u8();
  const verification =
    tag === 1
      ? ({ level: 'full' } as const)
      : tag === 0
        ? ({ level: 'partial', signatures: r.u8() } as const)
        : undefined;
  if (!verification) throw new RangeError(`unknown verification level ${tag}`);
  return {
    writeAuthority,
    verification,
    feedId: `0x${toHex(r.raw(32))}`,
    price: r.i64(),
    conf: r.u64(),
    expo: r.i32(),
    publishTime: r.i64AsNumber(),
    prevPublishTime: r.i64AsNumber(),
    emaPrice: r.i64(),
    emaConf: r.u64(),
    postedSlot: r.u64(),
  };
}

/**
 * Whether a price update proves a cover right now, by the same rules as `prove_touch` (PROTOCOL.md
 * §4.6 checks 3–7). The keeper uses it to pick updates; the program remains the judge.
 */
export function provesTouch(
  update: Pick<PriceUpdate, 'verification' | 'feedId' | 'expo' | 'publishTime' | 'price' | 'conf'>,
  cover: {
    feedId: string;
    expo: number;
    windowStart: number;
    windowEnd: number;
    maxConfBps: number;
    direction: 'down' | 'up';
    barrier: bigint;
  },
): boolean {
  return (
    update.verification.level === 'full' &&
    update.feedId === cover.feedId &&
    update.expo === cover.expo &&
    cover.windowStart <= update.publishTime &&
    update.publishTime <= cover.windowEnd &&
    update.price > 0n &&
    update.conf * 10_000n <= BigInt(cover.maxConfBps) * update.price &&
    (cover.direction === 'down' ? update.price <= cover.barrier : update.price >= cover.barrier)
  );
}

/**
 * A `PriceUpdateV2` account's bytes, as the Pyth receiver writes them. For tests and local forks
 * only: on a real cluster only the receiver can own such an account.
 */
export function encodePriceUpdate(
  update: Omit<PriceUpdate, 'writeAuthority'> & { writeAuthority?: PublicKey },
): Uint8Array {
  const w = new ByteWriter(
    ACCOUNT_SIZE.PriceUpdateV2 - (update.verification.level === 'full' ? 1 : 0),
  )
    .raw(DISCRIMINATORS.PriceUpdateV2, 8)
    .raw((update.writeAuthority ?? PublicKey.default).toBytes(), 32);
  if (update.verification.level === 'full') w.u8(1);
  else w.u8(0).u8(update.verification.signatures);
  w.raw(fromHex(update.feedId), 32)
    .i64(update.price)
    .u64(update.conf)
    .i32(update.expo)
    .i64(BigInt(update.publishTime))
    .i64(BigInt(update.prevPublishTime))
    .i64(update.emaPrice)
    .u64(update.emaConf)
    .u64(update.postedSlot);
  const bytes = new Uint8Array(ACCOUNT_SIZE.PriceUpdateV2);
  bytes.set(w.done());
  return bytes;
}
