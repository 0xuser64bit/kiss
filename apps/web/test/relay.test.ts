import { describe, expect, it } from 'vitest';
import { rpcRelay } from '../src/server/relay.ts';
import { throttle } from '../src/server/throttle.ts';

const open = () =>
  throttle({
    perClient: { burst: 100, perSecond: 100 },
    global: { burst: 100, perSecond: 100 },
    maxInFlight: 10,
    trustProxy: false,
  });
const KISS = '2Rg7a72ScjSoZhcwbAEm2pNxkJbtAimtZdCmQs1qL4N7';
const call = (body: unknown) =>
  new Request('http://site/api/rpc', { method: 'POST', body: JSON.stringify(body) });

function upstream(answers: Array<{ status?: number; result?: unknown }>) {
  const seen: string[] = [];
  const fetch = (async (_url: string, init?: RequestInit) => {
    seen.push(JSON.parse(String(init?.body)).method);
    const a = answers.shift() ?? { result: null };
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: a.result }), {
      status: a.status ?? 200,
    });
  }) as typeof globalThis.fetch;
  return { fetch, seen };
}

describe('rpcRelay', () => {
  it('is off without an upstream', async () => {
    const relay = rpcRelay({ url: undefined, scans: KISS, limits: open(), log: () => {} });
    expect((await relay(call({ id: 1, method: 'getSlot' }))).status).toBe(404);
  });

  it('refuses methods the app never sends, and batches', async () => {
    const up = upstream([]);
    const relay = rpcRelay({
      url: 'https://rpc',
      scans: KISS,
      limits: open(),
      log: () => {},
      fetch: up.fetch,
    });
    const airdrop = await relay(call({ id: 7, method: 'requestAirdrop', params: ['x', 1] }));
    expect(airdrop.status).toBe(400);
    expect(await airdrop.json()).toMatchObject({ id: 7, error: { code: -32601 } });
    expect((await relay(call([{ id: 1, method: 'getSlot' }]))).status).toBe(400);
    expect(up.seen).toEqual([]);
  });

  it('scans only the Kiss program', async () => {
    const up = upstream([{ result: [] }]);
    const relay = rpcRelay({
      url: 'https://rpc',
      scans: KISS,
      limits: open(),
      log: () => {},
      fetch: up.fetch,
    });
    const token = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
    const res = await relay(call({ id: 3, method: 'getProgramAccounts', params: [token, {}] }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ id: 3, error: { code: -32602 } });
    const ok = await relay(call({ id: 4, method: 'getProgramAccounts', params: [KISS, {}] }));
    expect(ok.status).toBe(200);
    expect(up.seen).toEqual(['getProgramAccounts']);
  });

  it('shares an identical read within a second and answers each caller with its own id', async () => {
    let t = 0;
    const up = upstream([{ result: 42 }, { result: 43 }]);
    const relay = rpcRelay({
      url: 'https://rpc',
      scans: KISS,
      limits: open(),
      log: () => {},
      fetch: up.fetch,
      now: () => t,
    });
    const a = await (await relay(call({ id: 'a', method: 'getSlot' }))).json();
    const b = await (await relay(call({ id: 'b', method: 'getSlot' }))).json();
    expect([a, b]).toEqual([
      { jsonrpc: '2.0', id: 'a', result: 42 },
      { jsonrpc: '2.0', id: 'b', result: 42 },
    ]);
    t = 1_000;
    expect((await (await relay(call({ id: 'c', method: 'getSlot' }))).json()).result).toBe(43);
    expect(up.seen).toEqual(['getSlot', 'getSlot']);
  });

  it('never shares a transaction', async () => {
    const up = upstream([{ result: 'sig1' }, { result: 'sig2' }]);
    const relay = rpcRelay({
      url: 'https://rpc',
      scans: KISS,
      limits: open(),
      log: () => {},
      fetch: up.fetch,
    });
    const tx = { method: 'sendTransaction', params: ['AQ=='] };
    await relay(call({ id: 1, ...tx }));
    await relay(call({ id: 2, ...tx }));
    expect(up.seen).toEqual(['sendTransaction', 'sendTransaction']);
  });

  it('passes a throttled upstream on as 429 and logs it', async () => {
    const logged: unknown[] = [];
    const up = upstream([{ status: 429 }]);
    const relay = rpcRelay({
      url: 'https://rpc',
      scans: KISS,
      limits: open(),
      log: (e) => logged.push(e),
      fetch: up.fetch,
    });
    const res = await relay(call({ id: 9, method: 'getSlot' }));
    expect(res.status).toBe(429);
    expect(logged).toHaveLength(1);
  });
});

// wallet-standard's getChainForEndpoint (@solana/wallet-standard-util 1.1.4), which extension
// wallets use to choose the chain they send on: anything not naming devnet is mainnet.
const chainFor = (endpoint: string) =>
  endpoint.includes('https://api.mainnet-beta.solana.com')
    ? 'solana:mainnet'
    : /\bdevnet\b/i.test(endpoint)
      ? 'solana:devnet'
      : /\btestnet\b/i.test(endpoint)
        ? 'solana:testnet'
        : /\blocalhost\b/i.test(endpoint) || /\b127\.0\.0\.1\b/.test(endpoint)
          ? 'solana:localnet'
          : 'solana:mainnet';

describe('the relay address', () => {
  it('names the cluster, so an extension wallet sends on it', async () => {
    const { relayEndpoint } = await import('../src/lib/config.ts');
    expect(chainFor('https://setakiss.vercel.app/api/rpc')).toBe('solana:mainnet');
    expect(chainFor(relayEndpoint('https://setakiss.vercel.app', 'devnet'))).toBe('solana:devnet');
    expect(chainFor(relayEndpoint('https://setakiss.vercel.app', 'mainnet'))).toBe(
      'solana:mainnet',
    );
    expect(chainFor(relayEndpoint('http://localhost:3000', 'localnet'))).toBe('solana:localnet');
  });
});
