// Phoenix PDAs, from the Rise SDK's derivations (RESEARCH.md §4) and checked against live
// accounts on 28 Nov 2026: a trader PDA derived for a real authority matched the trader account
// of its fills, and the spline derivation matched every market's published spline pubkey.
import type { PublicKey } from '@solana/web3.js';
import { PublicKey as Key } from '@solana/web3.js';
import { PHOENIX_PROGRAM_ID } from './constants.ts';

/** `["trader", authority, traderPdaIndex, subaccountIndex]`. The default account is 0, 0. */
export function traderAccountPda(
  authority: PublicKey | string,
  traderPdaIndex = 0,
  subaccountIndex = 0,
): PublicKey {
  return Key.findProgramAddressSync(
    [
      new TextEncoder().encode('trader'),
      new Key(authority).toBytes(),
      Uint8Array.of(traderPdaIndex, subaccountIndex),
    ],
    PHOENIX_PROGRAM_ID,
  )[0];
}

/** `["spline", market]`. */
export function splineCollectionPda(market: PublicKey): PublicKey {
  return Key.findProgramAddressSync(
    [new TextEncoder().encode('spline'), market.toBytes()],
    PHOENIX_PROGRAM_ID,
  )[0];
}
