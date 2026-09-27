// Jupiter Perps on mainnet (RESEARCH.md §4). Layouts from the community IDL, github.com/julianfssen/
// jupiter-perps-anchor-idl-parsing (MIT; community-maintained, not Jupiter's), checked against live
// accounts on 27 Sep 2026.
import { PublicKey } from '@solana/web3.js';

export const JUPITER_PERPS_PROGRAM_ID = new PublicKey(
  'PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu',
);
export const JLP_POOL = new PublicKey('5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq');

export const CUSTODIES = {
  SOL: new PublicKey('7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz'),
  ETH: new PublicKey('AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn'),
  BTC: new PublicKey('5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm'),
  USDC: new PublicKey('G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa'),
  USDT: new PublicKey('4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk'),
} as const;
export type CustodySymbol = keyof typeof CUSTODIES;
export const MARKETS = ['SOL', 'ETH', 'BTC'] as const satisfies readonly CustodySymbol[];
export type Market = (typeof MARKETS)[number];
export const STABLES = ['USDC', 'USDT'] as const satisfies readonly CustodySymbol[];

export function custodySymbol(custody: PublicKey): CustodySymbol | undefined {
  return (Object.keys(CUSTODIES) as CustodySymbol[]).find((s) => CUSTODIES[s].equals(custody));
}

/** Fixed-point scales of the Jupiter Perps program (the community example's constants). */
export const BPS_POWER = 10_000n;
export const RATE_POWER = 1_000_000_000n;
/** Prices and USD amounts carry 6 decimals. */
export const USD_DECIMALS = 6;
