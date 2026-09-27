import { PublicKey } from '@solana/web3.js';

// sha256("account:Position")[..8] and sha256("account:Custody")[..8], checked on live accounts.
const POSITION_DISCRIMINATOR = [0xaa, 0xbc, 0x8f, 0xe4, 0x7a, 0x40, 0xf7, 0xd0];
const CUSTODY_DISCRIMINATOR = [0x01, 0xb8, 0x30, 0x51, 0x5d, 0x83, 0x3f, 0x91];
/** Live Position accounts are 216 bytes; the IDL's 210 are a prefix, which is all we read. */
const POSITION_MIN = 210;
const CUSTODY_MIN = 312;

export type Side = 'long' | 'short';

export interface Position {
  owner: PublicKey;
  pool: PublicKey;
  custody: PublicKey;
  collateralCustody: PublicKey;
  openTime: number;
  updateTime: number;
  side: Side | 'none';
  /** Entry price, USD with 6 decimals. */
  price: bigint;
  sizeUsd: bigint;
  collateralUsd: bigint;
  realisedPnlUsd: bigint;
  cumulativeInterestSnapshot: bigint;
  lockedAmount: bigint;
}

/** The Custody fields the liquidation price needs. */
export interface Custody {
  mint: PublicKey;
  decimals: number;
  isStable: boolean;
  tradeImpactFeeScalar: bigint;
  maxLeverage: bigint;
  cumulativeInterestRate: bigint;
  decreasePositionBps: bigint;
}

const hasPrefix = (data: Uint8Array, prefix: number[]) => prefix.every((b, i) => data[i] === b);
const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);
const key = (data: Uint8Array, at: number) => new PublicKey(data.subarray(at, at + 32));
const u128 = (v: DataView, at: number) =>
  v.getBigUint64(at, true) + (v.getBigUint64(at + 8, true) << 64n);

export function decodePosition(data: Uint8Array): Position {
  if (data.length < POSITION_MIN || !hasPrefix(data, POSITION_DISCRIMINATOR)) {
    throw new RangeError('not a Jupiter Perps Position');
  }
  const v = view(data);
  const sides = ['none', 'long', 'short'] as const;
  return {
    owner: key(data, 8),
    pool: key(data, 40),
    custody: key(data, 72),
    collateralCustody: key(data, 104),
    openTime: Number(v.getBigInt64(136, true)),
    updateTime: Number(v.getBigInt64(144, true)),
    side: sides[data[152] ?? 0] ?? 'none',
    price: v.getBigUint64(153, true),
    sizeUsd: v.getBigUint64(161, true),
    collateralUsd: v.getBigUint64(169, true),
    realisedPnlUsd: v.getBigInt64(177, true),
    cumulativeInterestSnapshot: u128(v, 185),
    lockedAmount: v.getBigUint64(201, true),
  };
}

export function decodeCustody(data: Uint8Array): Custody {
  if (data.length < CUSTODY_MIN || !hasPrefix(data, CUSTODY_DISCRIMINATOR)) {
    throw new RangeError('not a Jupiter Perps Custody');
  }
  const v = view(data);
  return {
    mint: key(data, 40),
    decimals: data[104] ?? 0,
    isStable: data[105] === 1,
    tradeImpactFeeScalar: v.getBigUint64(151, true),
    maxLeverage: v.getBigUint64(175, true),
    cumulativeInterestRate: u128(v, 262),
    decreasePositionBps: v.getBigUint64(304, true),
  };
}
