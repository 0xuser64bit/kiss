// Hawkeye, Phoenix Perpetuals' read-only margin program (RESEARCH.md §4). Every view is a normal
// instruction simulated on the cluster: the program returns versioned, magic-prefixed bytes, the
// only signer a funded fee payer whose signature is never verified (`sigVerify: false`). All
// layouts below are the Rise SDK's published ones (ts/src/hawkeye.ts of Ellipsis-Labs/rise-public,
// 28 Nov 2026) and were exercised against live mainnet reads the same day; the golden fixtures in
// test/fixtures/mainnet.json are those reads.
import {
  ComputeBudgetProgram,
  type Connection,
  type PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  ACTIVE_TRADER_BUFFER,
  GLOBAL_TRADER_INDEX,
  HAWKEYE_PROGRAM_ID,
  PERP_ASSET_MAP,
  PHOENIX_GLOBAL_CONFIG,
  PHOENIX_PROGRAM_ID,
  type PhoenixMarket,
  QUOTE_LOTS_PER_USD,
  SIMULATION_FEE_PAYER,
} from './constants.ts';

/** sha256("global:view_<name>")[0..8], little-endian bytes as written on the wire. */
const DISCRIMINANTS = {
  margin: 'b20a7cadecd27506',
  marginForAsset: '2012affea1ed4d9b',
  liquidationPrice: 'f9c9bc602c684414',
  bbo: '375f232d53af1252',
  funding: 'c2138e49fa58a7bf',
} as const;
/** sha256("return:phoenix_hawkeye_<name>")[0..8]: the first eight bytes of each return. */
const MAGICS = {
  margin: '3f25ff3d9d5b5f95',
  asset: 'b91d5e28f8ff58db',
  liquidation: '4168ef60b1343dd2',
  bbo: '7141a71fa31fcaef',
  funding: '18dc26a2ee63a932',
} as const;
export const HAWKEYE_RETURN_VERSION = 1;

/** The accounts every Hawkeye view reads before its own: Phoenix, the config, the arenas, the map. */
function baseAccounts(): Array<{ pubkey: PublicKey; isSigner: false; isWritable: false }> {
  return [
    PHOENIX_PROGRAM_ID,
    PHOENIX_GLOBAL_CONFIG,
    ...GLOBAL_TRADER_INDEX,
    ...ACTIVE_TRADER_BUFFER,
    PERP_ASSET_MAP,
  ].map((pubkey) => ({ pubkey, isSigner: false as const, isWritable: false as const }));
}

export type HawkeyeView =
  | { kind: 'margin'; traderAccount: PublicKey }
  | { kind: 'margin_for_asset'; traderAccount: PublicKey; market: PhoenixMarket }
  | { kind: 'liquidation_price'; traderAccount: PublicKey; market: PhoenixMarket }
  | { kind: 'bbo'; market: PhoenixMarket };

/** The view instruction: 8 bytes, or 16 with the market's asset id little-endian at 8. */
export function hawkeyeViewInstruction(view: HawkeyeView): TransactionInstruction {
  const data = Buffer.alloc(view.kind === 'margin' || view.kind === 'bbo' ? 8 : 16);
  const hex = (text: string) => Buffer.from(text, 'hex');
  if (view.kind === 'margin') {
    data.set(hex(DISCRIMINANTS.margin), 0);
  } else if (view.kind === 'bbo') {
    data.set(hex(DISCRIMINANTS.bbo), 0);
  } else {
    const disc =
      view.kind === 'liquidation_price'
        ? DISCRIMINANTS.liquidationPrice
        : DISCRIMINANTS.marginForAsset;
    data.set(hex(disc), 0);
    data.writeUInt32LE(view.market.assetId, 8);
  }
  const keys = baseAccounts();
  if (view.kind === 'bbo') {
    keys.push({ pubkey: view.market.market, isSigner: false, isWritable: false });
    keys.push({ pubkey: view.market.spline, isSigner: false, isWritable: false });
  } else {
    keys.push({ pubkey: view.traderAccount, isSigner: false, isWritable: false });
  }
  return new TransactionInstruction({ programId: HAWKEYE_PROGRAM_ID, keys, data });
}

export interface SimulatedView {
  /** The RPC's instruction error, or null; an errored view carries no bytes. */
  err: unknown;
  /** The return data, already checked against Hawkeye's program id. */
  bytes: Uint8Array | undefined;
}

/**
 * Simulates one view read-only and returns its bytes. `recentBlockhash` lets a reader reuse one
 * fetch across a batch; without it one is fetched. Nothing here can spend: the fee payer never
 * signs and the RPC never sees a signature.
 */
export async function simulateHawkeyeView(
  connection: Connection,
  view: HawkeyeView,
  recentBlockhash?: string,
): Promise<SimulatedView> {
  const blockhash = recentBlockhash ?? (await connection.getLatestBlockhash()).blockhash;
  const message = new TransactionMessage({
    payerKey: SIMULATION_FEE_PAYER,
    recentBlockhash: blockhash,
    instructions: [
      // Hawkeye's views exceed the default budget: Phoenix's own SDK raises it the same way.
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      hawkeyeViewInstruction(view),
    ],
  }).compileToV0Message();
  const sim = await connection.simulateTransaction(new VersionedTransaction(message), {
    sigVerify: false,
    replaceRecentBlockhash: true,
  });
  const returned = sim.value.returnData;
  if (sim.value.err || !returned || returned.programId !== HAWKEYE_PROGRAM_ID.toBase58()) {
    return { err: sim.value.err ?? true, bytes: undefined };
  }
  const raw = returned.data[0];
  if (returned.data[1] !== 'base64') return { err: true, bytes: undefined };
  return { err: null, bytes: new Uint8Array(Buffer.from(raw, 'base64')) };
}

function reader(bytes: Uint8Array, expectedLength: number, label: string) {
  if (bytes.byteLength !== expectedLength) {
    throw new RangeError(
      `Hawkeye ${label} return: ${expectedLength} bytes expected, got ${bytes.byteLength}`,
    );
  }
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Fails closed: an unknown magic is a foreign return, never a view to trust. */
function checkMagic(bytes: Uint8Array, expected: string, label: string) {
  const magic = Buffer.from(bytes.subarray(0, 8)).toString('hex');
  if (magic !== expected) {
    throw new RangeError(`Hawkeye ${label} return magic ${magic}, expected ${expected}`);
  }
}

export interface HawkeyeBbo {
  version: number;
  bestBidTicks: bigint | null;
  bestAskTicks: bigint | null;
  markPriceTicks: bigint;
  indexPriceTicks: bigint;
}

const BBO_HAS_BID = 1 << 0;
const BBO_HAS_ASK = 1 << 1;

export function decodeBbo(bytes: Uint8Array): HawkeyeBbo {
  checkMagic(bytes, MAGICS.bbo, 'bbo');
  const v = reader(bytes, 64, 'bbo');
  const version = v.getUint16(8, true);
  if (version !== HAWKEYE_RETURN_VERSION) {
    throw new RangeError(
      `Hawkeye bbo return version ${version}, expected ${HAWKEYE_RETURN_VERSION}`,
    );
  }
  const flags = v.getUint8(10);
  return {
    version: v.getUint16(8, true),
    bestBidTicks: flags & BBO_HAS_BID ? v.getBigUint64(16, true) : null,
    bestAskTicks: flags & BBO_HAS_ASK ? v.getBigUint64(24, true) : null,
    markPriceTicks: v.getBigUint64(32, true),
    indexPriceTicks: v.getBigUint64(40, true),
  };
}

export type LiquidationStatus =
  | 'no_position'
  | 'found'
  | 'already_liquidatable'
  | 'no_price_in_bounds'
  | 'unknown';
export type PhoenixSide = 'flat' | 'long' | 'short' | 'unknown';

const LIQUIDATION_STATUSES = [
  'no_position',
  'found',
  'already_liquidatable',
  'no_price_in_bounds',
] as const;
const SIDES = ['flat', 'long', 'short'] as const;

export interface HawkeyeLiquidation {
  status: LiquidationStatus;
  side: PhoenixSide;
  liquidationPriceTicks: bigint;
  markPriceTicks: bigint;
  entryPriceQuoteLotsPerBaseLot: bigint;
  /** The account's cross-margin collateral after discounts, all positions included. */
  effectiveCollateralQuoteLots: bigint;
  maintenanceMarginQuoteLots: bigint;
}

export function decodeLiquidation(bytes: Uint8Array): HawkeyeLiquidation {
  checkMagic(bytes, MAGICS.liquidation, 'liquidation');
  const v = reader(bytes, 56, 'liquidation');
  const version = v.getUint16(12, true);
  if (version !== HAWKEYE_RETURN_VERSION) {
    throw new RangeError(
      `Hawkeye liquidation return version ${version}, expected ${HAWKEYE_RETURN_VERSION}`,
    );
  }
  return {
    status: LIQUIDATION_STATUSES[v.getUint8(14)] ?? 'unknown',
    side: SIDES[v.getUint8(15)] ?? 'unknown',
    liquidationPriceTicks: v.getBigUint64(16, true),
    markPriceTicks: v.getBigUint64(24, true),
    entryPriceQuoteLotsPerBaseLot: v.getBigUint64(32, true),
    effectiveCollateralQuoteLots: v.getBigInt64(40, true),
    maintenanceMarginQuoteLots: v.getBigUint64(48, true),
  };
}

export interface HawkeyeAsset {
  hasPositionOrOrders: boolean;
  /** Signed: negative lots are a short. */
  baseLots: bigint;
  markPriceTicks: bigint;
  entryPriceQuoteLotsPerBaseLot: bigint;
  /** Signed like base lots: the position's value at mark. */
  positionValueQuoteLots: bigint;
  unrealizedPnlQuoteLots: bigint;
}

export function decodeAsset(bytes: Uint8Array): HawkeyeAsset {
  checkMagic(bytes, MAGICS.asset, 'asset');
  const v = reader(bytes, 128, 'asset');
  const version = v.getUint16(12, true);
  if (version !== HAWKEYE_RETURN_VERSION) {
    throw new RangeError(
      `Hawkeye asset return version ${version}, expected ${HAWKEYE_RETURN_VERSION}`,
    );
  }
  return {
    hasPositionOrOrders: v.getUint8(14) !== 0,
    baseLots: v.getBigInt64(24, true),
    markPriceTicks: v.getBigUint64(40, true),
    entryPriceQuoteLotsPerBaseLot: v.getBigUint64(48, true),
    positionValueQuoteLots: v.getBigInt64(56, true),
    unrealizedPnlQuoteLots: v.getBigInt64(64, true),
  };
}

export interface HawkeyeMargin {
  positionCount: number;
  isLiquidatable: boolean;
  effectiveCollateralQuoteLots: bigint;
  maintenanceMarginQuoteLots: bigint;
}

export function decodeMargin(bytes: Uint8Array): HawkeyeMargin {
  checkMagic(bytes, MAGICS.margin, 'margin');
  const v = reader(bytes, 112, 'margin');
  const version = v.getUint16(8, true);
  if (version !== HAWKEYE_RETURN_VERSION) {
    throw new RangeError(
      `Hawkeye margin return version ${version}, expected ${HAWKEYE_RETURN_VERSION}`,
    );
  }
  return {
    positionCount: v.getUint16(10, true),
    isLiquidatable: v.getUint8(14) !== 0,
    effectiveCollateralQuoteLots: v.getBigInt64(24, true),
    maintenanceMarginQuoteLots: v.getBigUint64(56, true),
  };
}

/** A price tick is `tickSize × 10^baseLotsDecimals / 10^6` USD (RESEARCH.md §4). */
export function ticksToUsd(ticks: bigint, market: PhoenixMarket): number {
  return (
    Number(ticks * BigInt(market.tickSize) * 10n ** BigInt(market.baseLotsDecimals)) /
    Number(QUOTE_LOTS_PER_USD)
  );
}

/** An entry price in quote lots per base lot, in USD per base unit. */
export function quoteLotsPerBaseLotToUsd(quoteLots: bigint, market: PhoenixMarket): number {
  return Number(quoteLots * 10n ** BigInt(market.baseLotsDecimals)) / Number(QUOTE_LOTS_PER_USD);
}

/** Signed base lots to signed base units (0.01 SOL a lot for SOL, at its two decimals). */
export function baseLotsToUnits(baseLots: bigint, market: PhoenixMarket): number {
  return Number(baseLots) / 10 ** market.baseLotsDecimals;
}
