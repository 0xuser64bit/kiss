// Public configuration. Next inlines NEXT_PUBLIC_* at build time, so each is read literally, and
// none of them may hold a secret (ADR 0011).
import { KISS_PROGRAM_ID } from '@kiss/sdk';
import { PublicKey } from '@solana/web3.js';

export type Cluster = 'devnet' | 'localnet' | 'mainnet';

function key(value: string | undefined, fallback: string): PublicKey {
  try {
    return new PublicKey(value?.trim() || fallback);
  } catch {
    return new PublicKey(fallback);
  }
}

const cluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER?.trim();
export const CLUSTER: Cluster =
  cluster === 'localnet' || cluster === 'mainnet' ? cluster : 'devnet';
export const RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() || 'https://api.devnet.solana.com';
export const DEPLOYMENT = {
  programId: key(process.env.NEXT_PUBLIC_KISS_PROGRAM_ID, KISS_PROGRAM_ID.toBase58()),
  usdcMint: key(process.env.NEXT_PUBLIC_USDC_MINT, '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'),
};
export const MAKER_URLS = (process.env.NEXT_PUBLIC_MAKER_URLS ?? '')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);

/** Which cluster each kind of number comes from, for the labels every figure carries. */
export const COVER_CLUSTER_LABEL: string = CLUSTER;

export function explorerUrl(kind: 'tx' | 'address', value: string): string {
  const base = `https://explorer.solana.com/${kind}/${value}`;
  if (CLUSTER === 'mainnet') return base;
  if (CLUSTER === 'devnet') return `${base}?cluster=devnet`;
  return `${base}?cluster=custom&customUrl=${encodeURIComponent(RPC_URL)}`;
}

/** The σ the risk readout uses (maker A's default), always shown beside the numbers. */
export const READOUT_SIGMA: Record<'SOL' | 'BTC', number> = { SOL: 0.65, BTC: 0.45 };
