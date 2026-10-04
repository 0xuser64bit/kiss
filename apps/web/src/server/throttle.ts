// Guards the server's keyed mainnet RPC quota (SECURITY.md S27): route handlers that read mainnet for
// any address a client names charge each uncached read here. Cached answers cost nothing.
import { forwardedClient, rateLimiter } from '@kiss/sdk/node';

export interface Throttle {
  /** Take a slot for one upstream read, or `undefined` when the caller should answer 429. */
  acquire(headers: Headers): (() => void) | undefined;
}

export function throttle(o: {
  /** Per client, when a trusted proxy identifies clients. */
  perClient: { burst: number; perSecond: number };
  /** Across all clients. */
  global: { burst: number; perSecond: number };
  maxInFlight: number;
  /** Read the client from the last X-Forwarded-For entry; only true behind a proxy that appends it. */
  trustProxy: boolean;
  now?: () => number;
}): Throttle {
  const client = rateLimiter({ ...o.perClient, maxClients: 50_000, now: o.now });
  const global = rateLimiter({ ...o.global, maxClients: 1, now: o.now });
  let inFlight = 0;
  return {
    acquire(headers) {
      const who = o.trustProxy ? forwardedClient(headers.get('x-forwarded-for') ?? '') : undefined;
      if (who !== undefined && !client(who)) return undefined;
      if (inFlight >= o.maxInFlight || !global('all')) return undefined;
      inFlight += 1;
      let released = false;
      return () => {
        if (!released) inFlight -= 1;
        released = true;
      };
    },
  };
}
