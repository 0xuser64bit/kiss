import { type Connection, type GetProgramAccountsFilter, PublicKey } from '@solana/web3.js';
import { ByteReader, bytesEqual, fromHex, toBase58, toHex } from './bytes.ts';
import { ACCOUNT_SIZE, DISCRIMINATORS } from './constants.ts';
import { configPda, makerPda, vaultPda } from './pda.ts';
import type { Direction } from './quote.ts';
import { decodeTokenAccount } from './spl.ts';

export interface ConfigAccount {
  admin: PublicKey;
  usdcMint: PublicKey;
  vault: PublicKey;
  maxPayout: bigint;
  maxConfBps: number;
  startDelaySecs: number;
  graceSecs: number;
  paused: boolean;
  bump: number;
  vaultBump: number;
}

export interface MakerAccount {
  authority: PublicKey;
  free: bigint;
  bump: number;
}

export type CoverStatus = 'armed' | 'tripped' | 'expired';
const STATUSES: readonly CoverStatus[] = ['armed', 'tripped', 'expired'];

export interface CoverAccount {
  maker: PublicKey;
  buyer: PublicKey;
  feedId: string;
  direction: Direction;
  barrier: bigint;
  expo: number;
  windowStart: number;
  windowEnd: number;
  graceSecs: number;
  maxConfBps: number;
  payout: bigint;
  premium: bigint;
  nonce: bigint;
  status: CoverStatus;
  tripPrice: bigint;
  tripConf: bigint;
  tripPublishTime: number;
  bump: number;
}

/** Byte offsets of the `memcmp`-filtered Cover fields (PROTOCOL.md §3.4). */
export const COVER_OFFSETS = { maker: 8, buyer: 40, feedId: 72, status: 163 } as const;

function reader(data: Uint8Array, kind: 'Config' | 'Maker' | 'Cover'): ByteReader {
  if (data.length !== ACCOUNT_SIZE[kind]) {
    throw new RangeError(`${kind} account is ${data.length} bytes, not ${ACCOUNT_SIZE[kind]}`);
  }
  if (!bytesEqual(data.subarray(0, 8), DISCRIMINATORS[kind])) {
    throw new RangeError(`not a ${kind} account`);
  }
  return new ByteReader(data, 8);
}

const key = (r: ByteReader) => new PublicKey(r.raw(32));

export function decodeConfig(data: Uint8Array): ConfigAccount {
  const r = reader(data, 'Config');
  return {
    admin: key(r),
    usdcMint: key(r),
    vault: key(r),
    maxPayout: r.u64(),
    maxConfBps: r.u16(),
    startDelaySecs: r.u32(),
    graceSecs: r.u32(),
    paused: r.u8() === 1,
    bump: r.u8(),
    vaultBump: r.u8(),
  };
}

export function decodeMaker(data: Uint8Array): MakerAccount {
  const r = reader(data, 'Maker');
  return { authority: key(r), free: r.u64(), bump: r.u8() };
}

export function decodeCover(data: Uint8Array): CoverAccount {
  const r = reader(data, 'Cover');
  const maker = key(r);
  const buyer = key(r);
  const feedId = `0x${toHex(r.raw(32))}`;
  const direction: Direction = r.u8() === 0 ? 'down' : 'up';
  const barrier = r.i64();
  const expo = r.i32();
  const windowStart = r.i64AsNumber();
  const windowEnd = r.i64AsNumber();
  const graceSecs = r.u32();
  const maxConfBps = r.u16();
  const payout = r.u64();
  const premium = r.u64();
  const nonce = r.u64();
  const status = STATUSES[r.u8()];
  if (!status) throw new RangeError('unknown cover status');
  return {
    maker,
    buyer,
    feedId,
    direction,
    barrier,
    expo,
    windowStart,
    windowEnd,
    graceSecs,
    maxConfBps,
    payout,
    premium,
    nonce,
    status,
    tripPrice: r.i64(),
    tripConf: r.u64(),
    tripPublishTime: r.i64AsNumber(),
    bump: r.u8(),
  };
}

/** The last second a proof is accepted; settlement opens one second later. */
export const proofDeadline = (c: CoverAccount) => c.windowEnd + c.graceSecs;

export async function fetchConfig(
  connection: Connection,
  programId: PublicKey,
): Promise<ConfigAccount | null> {
  const info = await connection.getAccountInfo(configPda(programId));
  return info?.owner.equals(programId) ? decodeConfig(info.data) : null;
}

export async function fetchMaker(
  connection: Connection,
  programId: PublicKey,
  authority: PublicKey,
): Promise<MakerAccount | null> {
  const info = await connection.getAccountInfo(makerPda(programId, authority));
  return info?.owner.equals(programId) ? decodeMaker(info.data) : null;
}

export async function fetchCover(
  connection: Connection,
  programId: PublicKey,
  address: PublicKey,
): Promise<CoverAccount | null> {
  const info = await connection.getAccountInfo(address);
  return info?.owner.equals(programId) ? decodeCover(info.data) : null;
}

export interface CoverFilter {
  status?: CoverStatus;
  buyer?: PublicKey;
  maker?: PublicKey;
  feedId?: string;
}

/** `getProgramAccounts` filters for covers, by `memcmp` on the spec's offsets (PROTOCOL.md §3.4). */
export function coverFilters(filter: CoverFilter = {}): GetProgramAccountsFilter[] {
  const filters: GetProgramAccountsFilter[] = [
    { dataSize: ACCOUNT_SIZE.Cover },
    { memcmp: { offset: 0, bytes: toBase58(DISCRIMINATORS.Cover) } },
  ];
  if (filter.status) {
    const byte = STATUSES.indexOf(filter.status);
    filters.push({
      memcmp: { offset: COVER_OFFSETS.status, bytes: toBase58(Uint8Array.of(byte)) },
    });
  }
  if (filter.buyer)
    filters.push({ memcmp: { offset: COVER_OFFSETS.buyer, bytes: filter.buyer.toBase58() } });
  if (filter.maker)
    filters.push({ memcmp: { offset: COVER_OFFSETS.maker, bytes: filter.maker.toBase58() } });
  if (filter.feedId) {
    filters.push({
      memcmp: { offset: COVER_OFFSETS.feedId, bytes: toBase58(fromHex(filter.feedId)) },
    });
  }
  return filters;
}

/** Covers matching `filter`. */
export async function fetchCovers(
  connection: Connection,
  programId: PublicKey,
  filter: CoverFilter = {},
): Promise<Array<{ address: PublicKey; cover: CoverAccount }>> {
  const accounts = await connection.getProgramAccounts(programId, {
    filters: coverFilters(filter),
  });
  return accounts.map(({ pubkey, account }) => ({
    address: pubkey,
    cover: decodeCover(account.data),
  }));
}

/** Every Maker account. */
export async function fetchMakers(
  connection: Connection,
  programId: PublicKey,
): Promise<MakerAccount[]> {
  const accounts = await connection.getProgramAccounts(programId, {
    filters: [
      { dataSize: ACCOUNT_SIZE.Maker },
      { memcmp: { offset: 0, bytes: toBase58(DISCRIMINATORS.Maker) } },
    ],
  });
  return accounts.map(({ account }) => decodeMaker(account.data));
}

export async function fetchVaultBalance(connection: Connection, programId: PublicKey) {
  const info = await connection.getAccountInfo(vaultPda(programId));
  if (!info) throw new Error(`vault account not found for program ${programId.toBase58()}`);
  return decodeTokenAccount(info.data).amount;
}

export const CLOCK_SYSVAR = new PublicKey('SysvarC1ock11111111111111111111111111111111');

/** The Clock sysvar's `unix_timestamp`. */
export const decodeClock = (data: Uint8Array) => new ByteReader(data, 32).i64AsNumber();

/**
 * The cluster's clock: the `unix_timestamp` the program compares windows and deadlines against.
 * It can differ from this machine's clock by seconds, or more on a local fork.
 */
export async function fetchChainTime(connection: Connection): Promise<number> {
  const info = await connection.getAccountInfo(CLOCK_SYSVAR, 'confirmed');
  if (!info) throw new Error('no Clock sysvar');
  return decodeClock(info.data);
}
