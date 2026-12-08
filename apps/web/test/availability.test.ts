import { describe, expect, it } from 'vitest';
import { buyingAvailability, type ProgramState } from '../src/lib/availability.ts';

const maker = (ok: boolean) => ({ ok });

describe('buyingAvailability', () => {
  it('is live when the program is ready and every maker is quoting', () => {
    const state = buyingAvailability([maker(true), maker(true)], 'ready');
    expect(state).toEqual({
      level: 'live',
      label: 'Quoting now',
      detail: 'Both makers are signing quotes. Buying works.',
      canBuy: true,
    });
  });

  it('is degraded but still buyable when one maker is down', () => {
    const state = buyingAvailability([maker(true), maker(false)], 'ready');
    expect(state.level).toBe('degraded');
    expect(state.canBuy).toBe(true);
    expect(state.detail).toContain('1 of 2');
  });

  it('stops buying when no maker can quote', () => {
    const state = buyingAvailability([maker(false), maker(false)], 'ready');
    expect(state.level).toBe('unavailable');
    expect(state.canBuy).toBe(false);
    expect(state.label).toBe('Buying is paused');
  });

  it('stops buying when no makers are configured', () => {
    const state = buyingAvailability([], 'ready');
    expect(state.level).toBe('unavailable');
    expect(state.canBuy).toBe(false);
  });

  it('waits while maker health is still loading', () => {
    expect(buyingAvailability(undefined, 'ready', true).level).toBe('loading');
    expect(buyingAvailability(undefined, 'ready', true).canBuy).toBe(false);
  });

  it('reports an unreachable read as unavailable, not loading', () => {
    const state = buyingAvailability(undefined, 'unreachable', false);
    expect(state.level).toBe('unavailable');
    expect(state.canBuy).toBe(false);
  });

  it('keeps a paused program unbuyable even with healthy makers', () => {
    const state = buyingAvailability([maker(true), maker(true)], 'paused');
    expect(state.level).toBe('paused');
    expect(state.canBuy).toBe(false);
  });

  it('keeps a misconfigured deployment unbuyable', () => {
    const state = buyingAvailability([maker(true)], 'misconfigured');
    expect(state.level).toBe('unavailable');
    expect(state.canBuy).toBe(false);
  });

  it('does not count a maker whose named feed is stale, without pausing the whole maker', () => {
    const eth = '0xethfeed';
    const sol = '0xsolfeed';
    const both = [
      { ok: true, staleFeeds: [] as string[] },
      { ok: true, staleFeeds: [eth] },
    ];
    // SOL: both makers quote it.
    expect(buyingAvailability(both, 'ready', false, sol)).toMatchObject({
      level: 'live',
      canBuy: true,
    });
    // ETH: one maker names it stale, so it is degraded, not live.
    const ethState = buyingAvailability(both, 'ready', false, eth);
    expect(ethState.level).toBe('degraded');
    expect(ethState.canBuy).toBe(true);
    expect(ethState.detail).toContain('1 of 2');
  });

  it('says the market, not the makers, when every maker is up but the feed is stale', () => {
    const eth = '0xethfeed';
    const state = buyingAvailability(
      [
        { ok: true, staleFeeds: [eth] },
        { ok: true, staleFeeds: [eth] },
      ],
      'ready',
      false,
      eth,
    );
    expect(state.level).toBe('unavailable');
    expect(state.canBuy).toBe(false);
    expect(state.detail).toContain('market');
  });

  it('treats a missing or loading program as not buyable', () => {
    const states: ProgramState[] = ['missing', 'loading'];
    for (const program of states) {
      const state = buyingAvailability([maker(true)], program);
      expect(state.canBuy).toBe(false);
    }
  });
});
