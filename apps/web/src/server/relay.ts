// The browser's JSON-RPC, relayed to a keyed RPC so the key never reaches a browser (the /api/rpc
// route). Only the methods the app sends pass: reads, and sending or simulating a signed
// transaction. Identical reads within a second share one upstream call, which keeps a provider's
// quota for real work, and the caller's own id goes back on every answer.
import type { Throttle } from './throttle.ts';

export const RELAYED_READS = new Set([
  'getAccountInfo',
  'getBalance',
  'getBlockHeight',
  'getEpochInfo',
  'getFeeForMessage',
  'getGenesisHash',
  'getHealth',
  'getLatestBlockhash',
  'getMinimumBalanceForRentExemption',
  'getMultipleAccounts',
  'getProgramAccounts',
  'getRecentPrioritizationFees',
  'getSignaturesForAddress',
  'getSignatureStatuses',
  'getSlot',
  'getTokenAccountBalance',
  'getTransaction',
  'getVersion',
  'isBlockhashValid',
]);
const RELAYED_WRITES = new Set(['sendTransaction', 'simulateTransaction']);
const MAX_BODY = 64 * 1024;
const SHARE_MS = 1_000;

interface Call {
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

const answer = (id: unknown, status: number, code: number, message: string) =>
  Response.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { status });

export function rpcRelay(o: {
  /** The keyed upstream; unset turns the relay off (404). */
  url: string | undefined;
  /**
   * The one program `getProgramAccounts` may scan: Kiss. A scan of another program (SPL Token,
   * say) costs a provider's quota by the gigabyte, and the app never asks for one.
   */
  scans: string;
  limits: Throttle;
  log: (e: unknown) => void;
  fetch?: typeof fetch;
  now?: () => number;
}): (request: Request) => Promise<Response> {
  const shared = new Map<string, { at: number; body: Promise<string> }>();
  const now = o.now ?? Date.now;
  const upstream = (url: string, method: string, params: unknown) =>
    (o.fetch ?? fetch)(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(15_000),
    }).then(async (res) => {
      if (!res.ok)
        throw Object.assign(new Error(`upstream answered ${res.status}`), { status: res.status });
      return res.text();
    });

  return async (request) => {
    const url = o.url;
    if (!url) return new Response(null, { status: 404 });
    const text = await request.text();
    if (text.length > MAX_BODY) return answer(null, 413, -32600, 'request too large');
    let call: Call;
    try {
      call = JSON.parse(text) as Call;
    } catch {
      return answer(null, 400, -32700, 'parse error');
    }
    if (Array.isArray(call) || typeof call?.method !== 'string') {
      return answer(null, 400, -32600, 'one JSON-RPC call per request');
    }
    const { method } = call;
    const read = RELAYED_READS.has(method);
    if (!read && !RELAYED_WRITES.has(method))
      return answer(call.id, 400, -32601, 'method not relayed');
    const params = call.params ?? [];
    if (method === 'getProgramAccounts' && (params as unknown[])[0] !== o.scans) {
      return answer(call.id, 400, -32602, 'getProgramAccounts is relayed for Kiss only');
    }

    const release = o.limits.acquire(request.headers);
    if (!release) {
      const res = answer(call.id, 429, 429, 'Too many requests');
      res.headers.set('retry-after', '1');
      return res;
    }
    try {
      const key = read ? JSON.stringify([method, params]) : undefined;
      const hit = key ? shared.get(key) : undefined;
      let body: Promise<string>;
      if (key && hit && now() - hit.at < SHARE_MS) {
        body = hit.body;
      } else {
        body = upstream(url, method, params);
        if (key) {
          if (shared.size > 5_000) shared.clear(); // ponytail: crude bound; an LRU if traffic grows
          shared.set(key, { at: now(), body });
          body.catch(() => shared.delete(key));
        }
      }
      const parsed = JSON.parse(await body) as Record<string, unknown>;
      return Response.json(
        { ...parsed, id: call.id ?? null },
        { headers: { 'cache-control': 'no-store' } },
      );
    } catch (e) {
      o.log(e);
      return (e as { status?: number }).status === 429
        ? answer(call.id, 429, 429, 'Too many requests')
        : answer(call.id, 502, -32603, 'upstream unavailable');
    } finally {
      release();
    }
  };
}
