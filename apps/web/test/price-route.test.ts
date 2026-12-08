import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The route reads a shared `latestPrices`; the module is reset per test so the 1 s cache and the
// throttle buckets start clean. GET is imported after the mock is in place.
const latestPrices = vi.hoisted(() => vi.fn());
vi.mock('../src/server/price', () => ({ latestPrices }));
vi.mock('../src/server/env', () => ({
  WEB_TRUST_PROXY: false,
  MAINNET_RPC_URL: 'https://api.mainnet-beta.solana.com',
  PRICE_RPC_URL: 'https://api.mainnet-beta.solana.com',
  SOLANA_RPC_URL: undefined,
  PYTH_API_KEY: undefined,
  logUpstreamError: vi.fn(),
}));

const body = { source: 'hermes' as const, prices: {} };
let GET: (request: Request) => Promise<Response>;
beforeEach(async () => {
  vi.resetModules();
  latestPrices.mockReset();
  ({ GET } = await import('../app/api/price/route'));
});
afterEach(() => vi.restoreAllMocks());

const call = (ip = '1.2.3.4') =>
  GET(new Request('http://site/api/price', { headers: { 'x-forwarded-for': ip } }));

it('answers the prices with no-store, and only an error code on a failed read', async () => {
  latestPrices.mockResolvedValueOnce(body);
  const ok = await call();
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual(body);
  expect(ok.headers.get('cache-control')).toBe('no-store');

  // An upstream failure is a 502 with a code, never the upstream message.
  latestPrices.mockRejectedValueOnce(new Error('rpc key leaked-key at 1.2.3.4'));
  const failed = await call('5.6.7.8');
  expect(failed.status).toBe(502);
  expect(await failed.json()).toEqual({ error: 'price_unavailable' });
});

it('throttles a spray before the upstream read', async () => {
  latestPrices.mockResolvedValue(body);
  // Without a trusted proxy the client is not identified, so only the global burst of 60 applies:
  // the 61st request is 429, and it never reaches the upstream.
  for (let i = 0; i < 60; i++) expect((await call('9.9.9.9')).status).toBe(200);
  const limited = await call('9.9.9.9');
  expect(limited.status).toBe(429);
  expect(await limited.json()).toEqual({ error: 'rate_limited' });
  expect(limited.headers.get('retry-after')).toBe('1');
  expect(latestPrices).toHaveBeenCalledTimes(60);
});
