import type { AddressInfo } from 'node:net';
import { DEFAULT_POLICY } from '@kiss/pricing';
import {
  FEEDS,
  KISS_PROGRAM_ID,
  type PriceTick,
  type QuoteRequest,
  type QuoteResponse,
  verifyQuote,
} from '@kiss/sdk';
import { ed25519Signer, logger } from '@kiss/sdk/node';
import { Keypair } from '@solana/web3.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createMakerServer, type MakerDeps } from '../src/server.ts';

const NOW = Math.floor(Date.now() / 1000);
const maker = Keypair.generate();
const buyer = Keypair.generate();
const deployment = { programId: KISS_PROGRAM_ID, usdcMint: Keypair.generate().publicKey };
const tick: PriceTick = {
  feedId: FEEDS['SOL/USD'],
  price: 20_000_000_000n,
  conf: 2_000_000n,
  expo: -8,
  publishTime: NOW - 1,
};
const request: QuoteRequest = {
  buyer: buyer.publicKey.toBase58(),
  feedId: FEEDS['SOL/USD'],
  direction: 'down',
  barrier: '18200000000',
  expo: -8,
  windowEnd: NOW + 86_400,
  payout: '100000000',
};

const silent = { ...logger('test'), info() {}, warn() {}, error() {} };
let close: (() => void) | undefined;
afterEach(() => close?.());

async function start(over: Partial<MakerDeps> = {}) {
  const server = createMakerServer({
    name: 'T',
    signer: ed25519Signer(maker),
    deployment,
    policy: {
      ...DEFAULT_POLICY,
      minDistanceBps: 50,
      maxConfBps: 50,
      maxPayout: 100_000_000n,
      maxPriceAgeSecs: 10,
      startDelaySecs: 3,
    },
    ttlSecs: 10,
    price: (id) => (id === tick.feedId ? tick : undefined),
    sigma: (id) => (id === tick.feedId ? 0.6 : undefined),
    free: () => 1_000_000_000n,
    priceSource: 'test',
    feeds: [tick.feedId],
    allowedOrigins: ['http://localhost:3000'],
    rateLimit: { burst: 100, perSecond: 100 },
    trustProxy: false,
    log: silent,
    chainNow: () => NOW,
    machineNow: () => NOW,
    ...over,
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  close = () => server.close();
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const quote = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { base, quote };
}

describe('maker HTTP API (PROTOCOL.md §8)', () => {
  it('returns a signed quote that decodes to the request, with the golden premium', async () => {
    const { quote } = await start();
    const res = await quote(request);
    expect(res.status).toBe(200);
    const body = (await res.json()) as QuoteResponse;
    expect(body.maker).toBe(maker.publicKey.toBase58());
    expect(body.validUntil).toBe(NOW + 10);
    const verified = await verifyQuote(body, request, deployment, NOW);
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.quote.premium).toBe(522_238n);
    expect(body.premium).toBe('522238');
    expect(body.model?.fair).toBeCloseTo(0.0028020658, 9);
    expect(body.model?.spot).toBe('200.00000000');
  });

  it('asks for σ over the cover’s horizon on the cluster clock, and prices with it', async () => {
    const asked: Array<[string, number]> = [];
    const { quote } = await start({
      chainNow: () => NOW + 7,
      sigma: (id, t) => {
        asked.push([id, t]);
        return 0.9;
      },
    });
    const body = (await (await quote(request)).json()) as QuoteResponse;
    expect(asked).toEqual([[tick.feedId, request.windowEnd - (NOW + 7)]]);
    expect(body.model?.sigma).toBe(0.9);
  });

  it('uses a fresh nonce for every quote', async () => {
    const { quote } = await start();
    const a = (await (await quote(request)).json()) as QuoteResponse;
    const b = (await (await quote(request)).json()) as QuoteResponse;
    expect(a.message).not.toBe(b.message);
  });

  it('answers 400 for malformed requests', async () => {
    const { quote } = await start();
    const bad: Array<[unknown, RegExp]> = [
      ['{nope', /JSON/],
      [[], /buyer/],
      [{ ...request, buyer: 'not-a-key' }, /buyer/],
      [{ ...request, feedId: '0x1234' }, /feedId/],
      [{ ...request, direction: 'sideways' }, /direction/],
      [{ ...request, barrier: '-1' }, /barrier/],
      [{ ...request, barrier: '1.5' }, /barrier/],
      [{ ...request, barrier: '99999999999999999999' }, /barrier/],
      [{ ...request, expo: -6 }, /expo/],
      [{ ...request, windowEnd: 'soon' }, /windowEnd/],
      [{ ...request, payout: '999999' }, /payout/],
      [{ ...request, payout: 100 }, /payout/],
      [{ ...request, payout: '0' }, /payout/],
      [{ ...request, payout: '18446744073709551616' }, /payout/],
    ];
    for (const [body, detail] of bad) {
      const res = await quote(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      const json = (await res.json()) as { error: string; detail: string };
      expect(json.error).toBe('bad_request');
      expect(json.detail).toMatch(detail);
    }
  });

  it('refuses bodies over 4 KB', async () => {
    const { quote } = await start();
    const res = await quote({ ...request, padding: 'x'.repeat(5_000) });
    expect(res.status).toBe(400);
  });

  it('answers 409 no_quote with the reason, and 503 for a stale price', async () => {
    const { quote } = await start();
    const res = await quote({ ...request, barrier: '20000000000' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'no_quote', reason: 'barrier_crossed' });
    const btc = await quote({ ...request, feedId: FEEDS['BTC/USD'] });
    expect(await btc.json()).toEqual({ error: 'no_quote', reason: 'unsupported_feed' });

    const stale = await start({ machineNow: () => NOW + 60 });
    const s = await stale.quote({ ...request, windowEnd: NOW + 86_400 });
    expect(s.status).toBe(503);
    expect(await s.json()).toEqual({ error: 'stale_price' });
  });

  it('dates validUntil by the cluster clock, which is what fill_quote checks', async () => {
    const { quote } = await start({ chainNow: () => NOW + 30 });
    const body = (await (await quote(request)).json()) as QuoteResponse;
    expect(body.validUntil).toBe(NOW + 40);
  });

  it('parses payouts above i64 as u64, then refuses them as too large', async () => {
    const { quote } = await start();
    const res = await quote({ ...request, payout: '9223372036854775808' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'no_quote', reason: 'payout_too_large' });
  });

  it('rate-limits per client', async () => {
    const { quote } = await start({ rateLimit: { burst: 2, perSecond: 0.001 } });
    expect((await quote(request)).status).toBe(200);
    expect((await quote(request)).status).toBe(200);
    const limited = await quote(request);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: 'rate_limited' });
  });

  it('behind a proxy, limits by the address the proxy appended, not by spoofed entries', async () => {
    const { quote } = await start({ rateLimit: { burst: 2, perSecond: 0.001 }, trustProxy: true });
    const via = (spoofed: string) => quote(request, { 'x-forwarded-for': `${spoofed}, 1.2.3.4` });
    expect((await via('10.0.0.1')).status).toBe(200);
    expect((await via('10.0.0.2')).status).toBe(200);
    expect((await via('10.0.0.3')).status).toBe(429);
    // Another real client has its own bucket.
    expect((await quote(request, { 'x-forwarded-for': '5.6.7.8' })).status).toBe(200);
  });

  it('allows any origin when configured with *', async () => {
    const { quote } = await start({ allowedOrigins: ['*'] });
    const res = await quote(request, { origin: 'https://kiss-git-preview.vercel.app' });
    expect(res.headers.get('access-control-allow-origin')).toBe(
      'https://kiss-git-preview.vercel.app',
    );
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('allows CORS only for configured origins', async () => {
    const { base, quote } = await start();
    const ok = await quote(request, { origin: 'http://localhost:3000' });
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
    const other = await quote(request, { origin: 'https://evil.example' });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    const preflight = await fetch(`${base}/quote`, {
      method: 'OPTIONS',
      headers: { origin: 'http://localhost:3000', 'access-control-request-method': 'POST' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-methods')).toContain('POST');
  });

  it('reports per-feed freshness, and stays up while any advertised feed is fresh', async () => {
    // ETH/USD's keyless push feed can be minutes old while SOL/USD and BTC/USD are seconds old
    // (RESEARCH.md §1). One stale feed must not answer 503 for the whole maker.
    const eth = FEEDS['ETH/USD'];
    const sol = FEEDS['SOL/USD'];
    const prices: Record<string, PriceTick> = {
      [sol]: { ...tick, feedId: sol, publishTime: NOW - 2 },
      [eth]: { ...tick, feedId: eth, publishTime: NOW - 250 },
    };
    const { base } = await start({
      feeds: [sol, eth],
      price: (id) => prices[id],
      sigma: (id) => (id === sol || id === eth ? 0.6 : undefined),
      machineNow: () => NOW,
    });
    const res = await fetch(`${base}/health`);
    // Some feed is fresh, so the maker is up...
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.feedPrices).toEqual([
      { feedId: sol, priceAgeMs: 2000, ok: true },
      { feedId: eth, priceAgeMs: 250000, ok: false },
    ]);
    // ...and the stale feed is named, so a client gates that market, not the maker.
    expect(body.staleFeeds).toEqual([eth]);
  });

  it('answers 503 when every advertised feed is stale', async () => {
    const sol = FEEDS['SOL/USD'];
    const eth = FEEDS['ETH/USD'];
    const { base } = await start({
      feeds: [sol, eth],
      price: (id) => ({ ...tick, feedId: id, publishTime: NOW - 3_600 }),
      sigma: () => 0.6,
    });
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, staleFeeds: [sol, eth] });
  });

  it('reports health, and 503 when the price is stale', async () => {
    const { base } = await start();
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      ok: true,
      maker: maker.publicKey.toBase58(),
      name: 'T',
      feeds: [FEEDS['SOL/USD']],
      free: '1000.000000',
      version: '1',
    });
    const stale = await start({ price: () => ({ ...tick, publishTime: NOW - 3_600 }) });
    expect((await fetch(`${stale.base}/health`)).status).toBe(503);
  });

  it('reports the age of the last Hermes update, and omits it when keyless', async () => {
    const keyless = await start();
    const keylessBody = (await (await fetch(`${keyless.base}/health`)).json()) as Record<
      string,
      unknown
    >;
    expect(keylessBody).not.toHaveProperty('hermesAgeMs');
    let age: number | null = null;
    const withHermes = await start({ hermesAgeMs: () => age });
    const base = withHermes.base;
    const before = (await (await fetch(`${base}/health`)).json()) as Record<string, unknown>;
    expect(before.hermesAgeMs).toBeNull();
    age = 409;
    const after = (await (await fetch(`${base}/health`)).json()) as Record<string, unknown>;
    expect(after.hermesAgeMs).toBe(409);
  });

  it('stops quoting, and reports 503, while the cluster clock lags more than the start delay', async () => {
    const { base, quote } = await start({ chainNow: () => NOW - 4 });
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(503);
    expect(await health.json()).toMatchObject({ ok: false, clockLagSecs: 4 });
    const res = await quote(request);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'no_quote', reason: 'clock_lag' });
  });

  it('reserves collateral for signed quotes, so concurrent fills cannot overdraw free', async () => {
    // free is read from chain, which excludes *armed* covers but not quotes signed in the last ttl
    // that haven't filled yet. Without a reservation, N concurrent 90-USDC quotes each pass the
    // free check and all can fill against 100 USDC of free (SECURITY.md, aggregate exposure).
    const free = 100_000_000n; // 100 USDC
    let chain = NOW;
    const { quote } = await start({
      free: () => free,
      policy: {
        ...DEFAULT_POLICY,
        minDistanceBps: 50,
        maxConfBps: 50,
        maxPayout: 100_000_000n,
        maxPriceAgeSecs: 10,
        startDelaySecs: 3,
      },
      ttlSecs: 60,
      price: (id) => (id === tick.feedId ? { ...tick, publishTime: chain - 1 } : undefined),
      chainNow: () => chain,
      machineNow: () => chain,
    });
    const big = { ...request, payout: '90000000', barrier: '18300000000' };

    // The first quote reserves ~90 USDC of the 100; a second cannot also fit.
    expect((await quote(big)).status).toBe(200);
    const second = await quote(big);
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: 'no_quote', reason: 'insufficient_capital' });
    // Once the reservation's TTL lapses, the collateral is free again.
    chain = NOW + 61;
    expect((await quote(big)).status).toBe(200);
  });

  it('stops quoting and reports 503 while the chain read is stale', async () => {
    // A failed refreshChain must fail closed: quoting against a free balance (and clock offset)
    // that could be minutes old would promise collateral the maker may no longer have.
    const { base, quote } = await start({ chainStale: () => true });
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(503);
    expect(await health.json()).toMatchObject({ ok: false, chainStale: true });
    const res = await quote(request);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'no_quote', reason: 'clock_lag' });
  });

  it('answers 404 elsewhere', async () => {
    const { base } = await start();
    expect((await fetch(`${base}/quote`)).status).toBe(404);
    expect((await fetch(`${base}/`)).status).toBe(404);
  });
});
