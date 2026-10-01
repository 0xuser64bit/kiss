// Server-only configuration: imported by route handlers alone. A secret here must never be copied
// into a NEXT_PUBLIC_* variable (ADR 0011).
export const MAINNET_RPC_URL =
  process.env.MAINNET_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com';
/** Where the keyless push feeds are read; a local run points this at its validator. */
export const PRICE_RPC_URL = process.env.PRICE_RPC_URL?.trim() || MAINNET_RPC_URL;
/**
 * The cover cluster's RPC for the server: the faucet, and the /api/rpc relay that carries the
 * browser's JSON-RPC when NEXT_PUBLIC_RPC_RELAY is on. It may hold a provider key, so it never
 * reaches a browser.
 */
export const SOLANA_RPC_URL = process.env.SOLANA_RPC_URL?.trim() || undefined;
/** True behind a proxy that appends the client to X-Forwarded-For (Vercel, Fly.io). */
export const WEB_TRUST_PROXY = process.env.WEB_TRUST_PROXY?.trim() === 'true';
export const PYTH_API_KEY = process.env.PYTH_API_KEY?.trim() || undefined;
export const PYTH_HERMES_URL =
  process.env.PYTH_HERMES_URL?.trim() || 'https://pyth.dourolabs.app/hermes';

/**
 * Logs an upstream failure as a JSON line, with the RPC URLs (which can carry an API key) and the
 * Pyth key redacted. Route handlers answer with an error code only, never the upstream message.
 */
export function logUpstreamError(route: string, e: unknown) {
  let message = e instanceof Error ? e.message : String(e);
  for (const secret of [MAINNET_RPC_URL, PRICE_RPC_URL, SOLANA_RPC_URL, PYTH_API_KEY]) {
    if (secret) message = message.replaceAll(secret, '<redacted>');
  }
  console.error(JSON.stringify({ level: 'error', route, message }));
}
