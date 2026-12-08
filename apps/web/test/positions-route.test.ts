import { beforeEach, expect, it, vi } from 'vitest';

// The venues are mocked, so this pins the route's own taxonomy: a bad input is 400, a Phoenix or
// Hyperliquid failure is `degraded` (positions absent, not none), and a Jupiter failure is the
// route's 502 because Jupiter is the primary venue.
const deps = vi.hoisted(() => ({
  fetchOpenPositions: vi.fn(),
  readPhoenixPositions: vi.fn(),
}));
vi.mock('@kiss/jupiter', () => ({ fetchOpenPositions: deps.fetchOpenPositions }));
vi.mock('@kiss/phoenix', () => ({ readPhoenixPositions: deps.readPhoenixPositions }));
vi.mock('../src/server/env', () => ({
  WEB_TRUST_PROXY: false,
  MAINNET_RPC_URL: 'https://api.mainnet-beta.solana.com',
  PRICE_RPC_URL: 'https://api.mainnet-beta.solana.com',
  SOLANA_RPC_URL: undefined,
  PYTH_API_KEY: undefined,
  logUpstreamError: vi.fn(),
}));

let GET: (request: Request) => Promise<Response>;
beforeEach(async () => {
  vi.resetModules();
  deps.fetchOpenPositions.mockReset().mockResolvedValue([]);
  deps.readPhoenixPositions.mockReset().mockResolvedValue([]);
  ({ GET } = await import('../app/api/positions/route'));
});

const wallet = 'AejxpAk6bD1rVrucrNEqXykEfW4JKzaCfHzZkQrSW63E';
const call = (query: string) => GET(new Request(`http://site/api/positions?${query}`));

it('rejects a malformed wallet or Hyperliquid address with 400', async () => {
  expect((await call('wallet=nope')).status).toBe(400);
  expect((await call(`wallet=${wallet}&hl=0x1234`)).status).toBe(400);
});

it('reports a Phoenix failure as degraded, keeping the Jupiter positions', async () => {
  deps.fetchOpenPositions.mockResolvedValue([
    {
      address: { toBase58: () => 'Jp1' },
      market: 'SOL',
      side: 'long',
      collateral: 'SOL',
      position: { price: 1, sizeUsd: 2, collateralUsd: 3, openTime: 0 },
      liquidationPrice: 4,
      leverage: 5,
    },
  ]);
  deps.readPhoenixPositions.mockRejectedValue(new Error('phoenix down'));
  const body = await (await call(`wallet=${wallet}`)).json();
  expect(body.positions).toHaveLength(1);
  expect(body.degraded).toEqual(['phoenix']);
});

it('answers 502 when Jupiter, the primary venue, fails', async () => {
  deps.fetchOpenPositions.mockRejectedValue(new Error('jupiter down'));
  const res = await call(`wallet=${wallet}`);
  expect(res.status).toBe(502);
  expect(await res.json()).toEqual({ error: 'positions_unavailable' });
});
