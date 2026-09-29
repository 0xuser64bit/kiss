import { describe, expect, it } from 'vitest';
import { forwardedClient, rateLimiter } from '../src/node.ts';

describe('rateLimiter', () => {
  it('allows a burst, then refills at the rate', () => {
    let t = 0;
    const allow = rateLimiter({ burst: 2, perSecond: 1, maxClients: 10, now: () => t });
    expect([allow('a'), allow('a'), allow('a')]).toEqual([true, true, false]);
    expect(allow('b')).toBe(true);
    t = 1;
    expect([allow('a'), allow('a')]).toEqual([true, false]);
  });

  it('forgets idle clients instead of resetting everyone', () => {
    let t = 0;
    const allow = rateLimiter({ burst: 1, perSecond: 1, maxClients: 2, now: () => t });
    expect(allow('a')).toBe(true);
    expect(allow('b')).toBe(true);
    // Full: a new client is refused while both buckets are still refilling, and 'a' keeps its limit.
    expect(allow('c')).toBe(false);
    expect(allow('a')).toBe(false);
    // Once their buckets are full again, idle clients are dropped and newcomers fit.
    t = 5;
    expect(allow('c')).toBe(true);
  });
});

describe('forwardedClient', () => {
  it('takes the entry the trusted proxy appended, not one the client wrote', () => {
    expect(forwardedClient('6.6.6.6, 1.2.3.4')).toBe('1.2.3.4');
    expect(forwardedClient(' 1.2.3.4 ')).toBe('1.2.3.4');
    expect(forwardedClient('')).toBeUndefined();
    expect(forwardedClient(undefined)).toBeUndefined();
    expect(forwardedClient(['9.9.9.9', '1.2.3.4'])).toBe('1.2.3.4');
  });
});
