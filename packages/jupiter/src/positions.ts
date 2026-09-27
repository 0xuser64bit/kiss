import type { Connection, PublicKey } from '@solana/web3.js';
import { PublicKey as Key } from '@solana/web3.js';
import {
  type Custody,
  decodeCustody,
  decodePosition,
  type Position,
  type Side,
} from './accounts.ts';
import {
  CUSTODIES,
  type CustodySymbol,
  custodySymbol,
  JLP_POOL,
  JUPITER_PERPS_PROGRAM_ID,
  MARKETS,
  type Market,
  STABLES,
} from './constants.ts';
import { leverage, liquidationPrice } from './liquidation.ts';

/** `["position", wallet, pool, custody, collateralCustody, [side]]`: side 1 long, 2 short. */
export function positionPda(
  wallet: PublicKey,
  custody: PublicKey,
  collateralCustody: PublicKey,
  side: Side,
): PublicKey {
  return Key.findProgramAddressSync(
    [
      new TextEncoder().encode('position'),
      wallet.toBytes(),
      JLP_POOL.toBytes(),
      custody.toBytes(),
      collateralCustody.toBytes(),
      Uint8Array.of(side === 'long' ? 1 : 2),
    ],
    JUPITER_PERPS_PROGRAM_ID,
  )[0];
}

/** Every position a wallet can hold: longs collateralized in the asset, shorts in USDC or USDT. */
export function walletPositionPdas(wallet: PublicKey) {
  return MARKETS.flatMap((market) => [
    { market, side: 'long' as const, collateral: market as CustodySymbol },
    ...STABLES.map((stable) => ({
      market,
      side: 'short' as const,
      collateral: stable as CustodySymbol,
    })),
  ]).map((p) => ({
    ...p,
    address: positionPda(wallet, CUSTODIES[p.market], CUSTODIES[p.collateral], p.side),
  }));
}

export interface OpenPosition {
  address: PublicKey;
  market: Market;
  side: Side;
  collateral: CustodySymbol;
  position: Position;
  /** USD, 6 decimals. */
  liquidationPrice: bigint;
  leverage: number;
}

/** A wallet's open Jupiter Perps positions with their liquidation prices, in two RPC calls. */
export async function fetchOpenPositions(
  connection: Connection,
  wallet: PublicKey,
): Promise<OpenPosition[]> {
  const candidates = walletPositionPdas(wallet);
  const custodyKeys = Object.values(CUSTODIES);
  const infos = await connection.getMultipleAccountsInfo([
    ...candidates.map((c) => c.address),
    ...custodyKeys,
  ]);
  const custodies = new Map<string, Custody>();
  custodyKeys.forEach((k, i) => {
    const info = infos[candidates.length + i];
    if (info?.owner.equals(JUPITER_PERPS_PROGRAM_ID))
      custodies.set(k.toBase58(), decodeCustody(info.data));
  });
  const open: OpenPosition[] = [];
  candidates.forEach((c, i) => {
    const info = infos[i];
    if (!info?.owner.equals(JUPITER_PERPS_PROGRAM_ID)) return;
    const position = decodePosition(info.data);
    if (position.sizeUsd === 0n || position.side === 'none') return;
    const custody = custodies.get(position.custody.toBase58());
    const collateral = custodies.get(position.collateralCustody.toBase58());
    if (!custody || !collateral || !custodySymbol(position.custody)) return;
    open.push({
      address: c.address,
      market: c.market,
      side: position.side,
      collateral: c.collateral,
      position,
      liquidationPrice: liquidationPrice(position, custody, collateral),
      leverage: leverage(position),
    });
  });
  return open;
}
