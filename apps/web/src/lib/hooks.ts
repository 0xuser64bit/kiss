'use client';

import { associatedTokenAddress, decodeTokenAccount, fetchChainTime } from '@kiss/sdk';
import type { PublicKey } from '@solana/web3.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CLUSTER, DEPLOYMENT } from './config';
import { readConnection } from './rpc';

/** A failed read in words a visitor can act on, never a raw JSON-RPC body. */
export function readableError(e: unknown): string {
  const message = (e as Error)?.message || String(e) || 'The request failed.';
  if (/\b429\b|too many requests/i.test(message))
    return `The ${CLUSTER} RPC is rate-limiting this browser for a moment; retrying.`;
  if (/\b5\d\d\b|service unavailable|bad gateway/i.test(message))
    return `The ${CLUSTER} RPC is unavailable right now; retrying.`;
  if (/failed to fetch|fetch failed|networkerror|network request failed|timed? ?out/i.test(message))
    return 'The network request failed; retrying.';
  return message.length > 160 ? `${message.slice(0, 157)}…` : message;
}

export interface Polled<T> {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  refresh: () => void;
}

/** Runs `load` now and every `ms` (slower while the tab is hidden, sooner after a failure); `null` skips it. */
export function usePoll<T>(load: (() => Promise<T>) | null, ms: number, key: string): Polled<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(Boolean(load));
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const shown = useRef(key);

  // `key` names what `load` reads (load itself is kept in a ref); `tick` forces a refresh, which
  // keeps the current data on screen until the new read lands.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (shown.current !== key) {
      shown.current = key;
      setData(undefined);
      setError(undefined);
    }
    const run = async () => {
      const fn = loadRef.current;
      if (!fn) {
        setLoading(false);
        return;
      }
      let failed = false;
      try {
        const value = await fn();
        if (alive) {
          setData(value);
          setError(undefined);
        }
      } catch (e) {
        failed = true;
        if (alive) setError(readableError(e));
      } finally {
        if (alive) {
          setLoading(false);
          // A failed read (a throttled RPC, a dropped connection) retries within 5 s rather than
          // after the full interval, which is a minute for some reads.
          const next = failed ? Math.min(ms, 5_000) : document.hidden ? ms * 4 : ms;
          timer = setTimeout(run, next);
        }
      }
    };
    setLoading(Boolean(loadRef.current));
    void run();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [key, ms, tick]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, refresh };
}

/**
 * The cluster's clock, which is what quotes expire and windows open by. Returns unix seconds on
 * that clock, updated every second.
 */
export function useChainNow(): number {
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    let alive = true;
    const sync = async () => {
      try {
        const chain = await fetchChainTime(readConnection);
        if (alive) setOffset(chain - Date.now() / 1000);
      } catch {
        // Keep the last offset; the machine clock is a fine fallback for display.
      }
    };
    void sync();
    const every = setInterval(sync, 30_000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000 + offset)), 1_000);
    setNow(Math.floor(Date.now() / 1000 + offset));
    return () => clearInterval(t);
  }, [offset]);
  return now;
}

/** The wallet's balance of the deployment's USDC, in base units; 0 when it has no token account. */
export function useUsdcBalance(owner: PublicKey | null): Polled<bigint> {
  return usePoll(
    owner
      ? async () => {
          const ata = associatedTokenAddress(owner, DEPLOYMENT.usdcMint);
          const info = await readConnection.getAccountInfo(ata, 'confirmed');
          return info ? decodeTokenAccount(info.data).amount : 0n;
        }
      : null,
    15_000,
    `usdc:${owner?.toBase58()}`,
  );
}
