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
/** The cover cluster's public RPC: key-free, for subscriptions, and for reads when no relay runs. */
export const PUBLIC_RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() || 'https://api.devnet.solana.com';
const RELAY = process.env.NEXT_PUBLIC_RPC_RELAY?.trim() === 'true';
/**
 * The relay's address names the cluster: extension wallets sign and send on the chain they read
 * from the connection's URL (wallet-standard's getChainForEndpoint: "devnet" as a word, else
 * mainnet), so a bare /api/rpc sent every Kiss transaction to mainnet.
 */
export const relayEndpoint = (origin: string, cluster: Cluster) => `${origin}/api/rpc/${cluster}`;
/**
 * Where the browser sends JSON-RPC: this site's relay when it relays to a keyed provider (the key
 * stays on the server), else the public RPC. Server-side rendering never sends any.
 */
export const RPC_URL =
  RELAY && typeof window !== 'undefined'
    ? relayEndpoint(window.location.origin, CLUSTER)
    : PUBLIC_RPC_URL;
/** Subscriptions go to the public RPC's WebSocket (the relay is HTTP only), as web3.js derives it. */
export const WS_URL = (() => {
  const u = new URL(PUBLIC_RPC_URL);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  if (u.port) u.port = String(Number(u.port) + 1);
  return u.toString();
})();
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
  return `${base}?cluster=custom&customUrl=${encodeURIComponent(PUBLIC_RPC_URL)}`;
}

/** The σ the risk readout uses (maker A's default), always shown beside the numbers. */
export const READOUT_SIGMA: Record<'SOL' | 'ETH' | 'BTC', number> = {
  SOL: 0.65,
  ETH: 0.6,
  BTC: 0.45,
};
