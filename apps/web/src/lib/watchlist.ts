// A browser-local watchlist: product state, not money state. No account, no server, no secrets.
import { isHyperliquidAddress } from './hyperliquid.ts';

export interface WatchEntry {
  wallet: string;
  hl: string;
}

const MAX = 12;
const base58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const clean = (entry: unknown): WatchEntry | undefined => {
  if (typeof entry !== 'object' || entry === null) return undefined;
  const value = entry as { wallet?: unknown; hl?: unknown };
  if (typeof value.wallet !== 'string' || !base58.test(value.wallet)) return undefined;
  const hl = typeof value.hl === 'string' && isHyperliquidAddress(value.hl) ? value.hl : '';
  return { wallet: value.wallet, hl };
};

export function parseWatchlist(raw: string | undefined): WatchEntry[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: WatchEntry[] = [];
  for (const item of parsed) {
    const entry = clean(item);
    if (!entry || seen.has(entry.wallet)) continue;
    seen.add(entry.wallet);
    out.push(entry);
    if (out.length === MAX) break;
  }
  return out;
}

export function serializeWatchlist(entries: readonly WatchEntry[]): string {
  return JSON.stringify(entries.slice(0, MAX));
}

export function addWatch(entries: readonly WatchEntry[], wallet: string, hl = ''): WatchEntry[] {
  if (!base58.test(wallet)) return [...entries];
  const next = [{ wallet, hl: isHyperliquidAddress(hl) ? hl : '' }];
  for (const entry of entries) if (entry.wallet !== wallet) next.push(entry);
  return next.slice(0, MAX);
}

export function removeWatch(entries: readonly WatchEntry[], wallet: string): WatchEntry[] {
  return entries.filter((entry) => entry.wallet !== wallet);
}
