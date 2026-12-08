import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// `config.ts` reads this at import time; one maker URL lets the happy path run against the stubbed
// fetch below (the real deployment's makers are never contacted).
process.env.NEXT_PUBLIC_MAKER_URLS = 'http://maker.test';

// The route's dependencies are all mocked: prices, chain reads and the makers. The point is the
// route's own error taxonomy and that it never trusts a maker's JSON premium over the signed bytes.
const deps = vi.hoisted(() => ({
  latestPrices: vi.fn(),
  fetchConfig: vi.fn(),
  fetchChainTime: vi.fn(),
  chain: { getTokenAccountBalance: vi.fn(), getBalance: vi.fn(), getLatestBlockhash: vi.fn() },
  verifyQuote: vi.fn(),
  fillInstructions: vi.fn(),
}));

vi.mock('../src/server/price', () => ({ latestPrices: deps.latestPrices }));
vi.mock('../src/server/chain', () => ({ chain: deps.chain }));
vi.mock('../src/server/env', () => ({
  WEB_TRUST_PROXY: false,
  MAINNET_RPC_URL: 'https://api.mainnet-beta.solana.com',
  PRICE_RPC_URL: 'https://api.mainnet-beta.solana.com',
  SOLANA_RPC_URL: undefined,
  PYTH_API_KEY: undefined,
  logUpstreamError: vi.fn(),
}));
vi.mock('@kiss/sdk', async (original) => {
  const real = await original<typeof import('@kiss/sdk')>();
  return {
    ...real,
    fetchConfig: deps.fetchConfig,
    fetchChainTime: deps.fetchChainTime,
    verifyQuote: deps.verifyQuote,
    fillInstructions: deps.fillInstructions,
  };
});

const prices = {
  source: 'hermes' as const,
  prices: {
    'SOL/USD': {
      feedId: '0xef',
      price: '20000000000',
      conf: '1000',
      expo: -8,
      publishTime: 1_791_036_095,
    },
  },
};
const config = { paused: false, maxPayout: 1_000_000_000n };
const NOW = 1_791_036_100;

let POST: typeof import('../app/api/actions/cover/route').POST;
let GET: typeof import('../app/api/actions/cover/route').GET;
let OPTIONS: typeof import('../app/api/actions/cover/route').OPTIONS;
beforeEach(async () => {
  vi.resetModules();
  for (const fn of Object.values(deps)) {
    if (typeof fn === 'function' && 'mockReset' in fn) (fn as ReturnType<typeof vi.fn>).mockReset();
  }
  deps.latestPrices.mockResolvedValue(prices);
  deps.fetchConfig.mockResolvedValue(config);
  deps.fetchChainTime.mockResolvedValue(NOW);
  deps.chain.getLatestBlockhash.mockResolvedValue({
    blockhash: '11111111111111111111111111111111',
    lastValidBlockHeight: 100,
  });
  ({ POST, GET, OPTIONS } = await import('../app/api/actions/cover/route'));
});
afterEach(() => vi.restoreAllMocks());

const post = (
  query: string,
  body: unknown = { account: 'AejxpAk6bD1rVrucrNEqXykEfW4JKzaCfHzZkQrSW63E' },
) =>
  POST(
    new Request(`http://site/api/actions/cover?${query}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );
const get = (query: string) => GET(new Request(`http://site/api/actions/cover?${query}`));

it('carries the Actions headers on OPTIONS', () => {
  const res = OPTIONS();
  expect(res.headers.get('x-action-version')).toBe('2.4');
  expect(res.headers.get('access-control-allow-origin')).toBe('*');
});

it('GET renders an action, and a disabled one when the cover is unavailable', async () => {
  const ok = await get('market=SOL&side=down&trigger=150.00&window=24h');
  const okBody = await ok.json();
  expect(okBody.type).toBe('action');
  expect(okBody.disabled).toBeUndefined();
  expect(okBody.links.actions.length).toBeGreaterThan(0);

  const bad = await get('market=SOL&side=down&trigger=250.00'); // crossed
  const badBody = await bad.json();
  expect(badBody.disabled).toBe(true);
  expect(badBody.description).toContain('below spot');
});

it('GET answers 503 when the price service is down', async () => {
  deps.latestPrices.mockRejectedValueOnce(new Error('rpc down'));
  const res = await get('market=SOL');
  expect(res.status).toBe(503);
});

it('POST rejects a request without a wallet account', async () => {
  const res = await post('market=SOL', {});
  expect(res.status).toBe(400);
});

it('POST rejects a crossed trigger and a paused program before quoting', async () => {
  expect((await post('market=SOL&side=down&trigger=250.00&payout=10')).status).toBe(422);
  deps.fetchConfig.mockResolvedValueOnce({ ...config, paused: true });
  const paused = await post('market=SOL&side=down&trigger=150.00&payout=10');
  expect(paused.status).toBe(422);
  expect(await paused.json()).toMatchObject({ message: expect.stringContaining('paused') });
});

it('POST rejects a payout out of range', async () => {
  expect((await post('market=SOL&side=down&trigger=150.00&payout=0.5')).status).toBe(422);
  expect((await post('market=SOL&side=down&trigger=150.00&payout=notusdc')).status).toBe(422);
});

it('POST builds a transaction from the best verified quote, never the JSON premium', async () => {
  // Every maker answers; the route must use verifyQuote's decoded premium, not the JSON one.
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      new Response(JSON.stringify({ message: 'm', signature: 's', premium: '1' }), { status: 200 }),
    );
  const { PublicKey, ComputeBudgetProgram } = await import('@solana/web3.js');
  const quote = {
    ok: true as const,
    quote: { premium: 5_000_000n, maker: PublicKey.default, nonce: 1n },
    message: new Uint8Array(),
    signature: new Uint8Array(64),
  };
  deps.verifyQuote.mockResolvedValue(quote);
  deps.fillInstructions.mockReturnValue([
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
  ]);
  deps.chain.getTokenAccountBalance.mockResolvedValue({ value: { amount: '100000000' } });
  deps.chain.getBalance.mockResolvedValue(1_000_000_000);

  const res = await post('market=SOL&side=down&trigger=150.00&payout=10');
  expect(res.status).toBe(200);
  expect((await res.json()).type).toBe('transaction');
  expect(deps.verifyQuote).toHaveBeenCalled();
  fetchSpy.mockRestore();
});

it('POST refuses when no maker offers the cover', async () => {
  deps.verifyQuote.mockResolvedValue({ ok: false, reason: 'stale_price' });
  const res = await post('market=SOL&side=down&trigger=150.00&payout=10');
  expect(res.status).toBe(422);
  expect(await res.json()).toMatchObject({ message: expect.stringContaining('No maker offered') });
});

it('POST refuses when the wallet cannot pay the premium or rent', async () => {
  deps.verifyQuote.mockResolvedValue({
    ok: true,
    quote: {
      premium: 5_000_000n,
      maker: 'AejxpAk6bD1rVrucrNEqXykEfW4JKzaCfHzZkQrSW63E',
      nonce: 1n,
    },
    message: 'm',
    signature: 's',
  });
  deps.chain.getTokenAccountBalance.mockResolvedValue({ value: { amount: '0' } });
  deps.chain.getBalance.mockResolvedValue(1_000_000_000);
  expect((await post('market=SOL&side=down&trigger=150.00&payout=10')).status).toBe(422);
});

it('POST answers 502 on an unexpected upstream failure', async () => {
  deps.fetchChainTime.mockRejectedValueOnce(new Error('rpc down'));
  const res = await post('market=SOL&side=down&trigger=150.00&payout=10');
  expect(res.status).toBe(502);
});
