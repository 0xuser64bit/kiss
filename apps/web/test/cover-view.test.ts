import { type CoverAccount, type CoverHistory, FEEDS } from '@kiss/sdk';
import { Keypair } from '@solana/web3.js';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { CoverView } from '../src/components/CoverView.tsx';

const history = vi.hoisted(() => ({
  data: undefined as CoverHistory | null | undefined,
  error: undefined as string | undefined,
}));
const active = vi.hoisted(() => ({
  data: null as CoverAccount | null,
  proofError: undefined as string | undefined,
}));
vi.mock('../src/lib/hooks.ts', () => ({
  useChainNow: () => 0,
  usePoll: (_load: unknown, _ms: number, key: string) => ({
    data: key.startsWith('cover:') ? active.data : undefined,
    error: key.startsWith('proof:') ? active.proofError : undefined,
    loading: false,
    refresh: () => {},
    ...(key.startsWith('history:') ? history : {}),
  }),
}));
afterEach(() => {
  history.data = undefined;
  history.error = undefined;
  active.data = null;
  active.proofError = undefined;
});
vi.mock('@solana/wallet-adapter-react', () => ({
  useConnection: () => ({ connection: {} }),
  useWallet: () => ({ publicKey: null }),
}));
const render = () =>
  renderToStaticMarkup(
    createElement(CoverView, { address: '2TMa6eyxVXVxToH11PWCA2q8eWrVUrCT6ef9JmgUeaQf' }),
  );

it('reports an unavailable closed-cover history instead of a missing cover', () => {
  history.error = 'History RPC unavailable';
  expect(render()).toContain('Couldn’t read this cover');
  expect(render()).toContain(history.error);
  expect(render()).not.toContain('No cover at');
});

it('waits for the first history read before saying a closed cover is missing', () => {
  expect(render()).toContain('Reading the cover from chain');
  history.data = null;
  expect(render()).toContain('No cover at');
});

it('reports bounded incomplete history without saying the cover is missing', () => {
  history.error = 'Cover history incomplete: the bounded scan limit was reached.';
  expect(render()).toContain(history.error);
  expect(render()).not.toContain('No cover at');
});

it('keeps account-backed payout evidence and explains an unavailable proof lookup', () => {
  active.data = {
    maker: Keypair.generate().publicKey,
    buyer: Keypair.generate().publicKey,
    feedId: FEEDS['SOL/USD'],
    direction: 'down',
    barrier: 18_320_000_000n,
    expo: -8,
    windowStart: 1_790_000_003,
    windowEnd: 1_790_003_600,
    graceSecs: 600,
    maxConfBps: 50,
    payout: 100_000_000n,
    premium: 522_238n,
    nonce: 42n,
    status: 'tripped',
    tripPrice: 18_310_000_000n,
    tripConf: 900_000n,
    tripPublishTime: 1_790_000_603,
    bump: 255,
  };
  active.proofError = 'Cover history unavailable: a transaction could not be read.';
  const html = render();
  expect(html).toContain('Touched, proven, paid');
  expect(html).toContain(active.proofError);
  expect(html).not.toContain('not in recent history');
  expect(html).not.toContain('explorer.solana.com/tx/');
});
