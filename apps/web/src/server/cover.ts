// A cover read on the server, for its social card and its page's title.
import { type CoverAccount, fetchCover } from '@kiss/sdk';
import { PublicKey } from '@solana/web3.js';
import { DEPLOYMENT } from '@/lib/config';
import { chain } from './chain';
import { throttle } from './throttle';

// Metadata and both social images use this boundary, not the browser's controlled RPC relay.
// Instance-local limits: aggregate quotas across replicas still need hosting/provider controls.
const upstream = throttle({
  perClient: { burst: 12, perSecond: 2 },
  global: { burst: 12, perSecond: 2 },
  maxInFlight: 4,
  trustProxy: false,
});
const cache = new Map<string, { at: number; cover: CoverAccount | null }>();
const pending = new Map<string, Promise<CoverAccount | null>>();

/** The cover at `address`, or null when there is none, the address is malformed or the read fails. */
export async function readCover(address: string): Promise<CoverAccount | null> {
  let key: PublicKey;
  try {
    key = new PublicKey(address);
  } catch {
    return null;
  }
  const id = key.toBase58();
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 5_000) return hit.cover;
  const active = pending.get(id);
  if (active) return active;
  const release = upstream.acquire(new Headers());
  if (!release) return null; // Generic metadata is preferable to spending unbounded quota.
  const read = fetchCover(chain, DEPLOYMENT.programId, key)
    .then((cover) => {
      if (cache.size >= 1_000) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(id, { at: Date.now(), cover });
      return cover;
    })
    .catch(() => null) // Failures aren't negative-cache entries; a later call may recover.
    .finally(() => {
      pending.delete(id);
      release();
    });
  pending.set(id, read);
  return read;
}
