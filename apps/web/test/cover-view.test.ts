import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { CoverView } from '../src/components/CoverView.tsx';

const history = vi.hoisted(() => ({
  data: undefined as null | undefined,
  error: undefined as string | undefined,
}));
vi.mock('../src/lib/hooks.ts', () => ({
  useChainNow: () => 0,
  usePoll: (_load: unknown, _ms: number, key: string) => ({
    data: key.startsWith('cover:') ? null : undefined,
    error: undefined,
    loading: false,
    refresh: () => {},
    ...(key.startsWith('history:') ? history : {}),
  }),
}));
afterEach(() => {
  history.data = undefined;
  history.error = undefined;
});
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
