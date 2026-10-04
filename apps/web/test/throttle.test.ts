import { describe, expect, it } from 'vitest';
import { throttle } from '../src/server/throttle.ts';

const from = (ip: string) => new Headers({ 'x-forwarded-for': `9.9.9.9, ${ip}` });
const options = {
  perClient: { burst: 2, perSecond: 0.001 },
  global: { burst: 5, perSecond: 0.001 },
  maxInFlight: 3,
  trustProxy: true,
  now: () => 0,
};

describe('positions throttle (SECURITY.md S27)', () => {
  it('limits one client, and every client together', () => {
    const t = throttle(options);
    const take = (ip: string) => {
      const release = t.acquire(from(ip));
      release?.();
      return release !== undefined;
    };
    expect([take('1.1.1.1'), take('1.1.1.1'), take('1.1.1.1')]).toEqual([true, true, false]);
    // A spray of fresh addresses runs into the global cap: 5 reads in all.
    expect(['2.2.2.2', '3.3.3.3', '4.4.4.4', '5.5.5.5'].map(take)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('caps reads in flight, and frees the slot on release', () => {
    const t = throttle({ ...options, perClient: { burst: 100, perSecond: 1 } });
    const held = [
      t.acquire(from('1.1.1.1')),
      t.acquire(from('1.1.1.1')),
      t.acquire(from('1.1.1.1')),
    ];
    expect(held.every(Boolean)).toBe(true);
    expect(t.acquire(from('1.1.1.1'))).toBeUndefined();
    held[0]?.();
    held[0]?.(); // releasing twice frees one slot, not two
    expect(t.acquire(from('1.1.1.1'))).toBeDefined();
    expect(t.acquire(from('1.1.1.1'))).toBeUndefined();
  });

  it('without a trusted proxy, only the global limits apply', () => {
    const t = throttle({ ...options, trustProxy: false });
    const results = Array.from({ length: 6 }, () => {
      const release = t.acquire(from('1.1.1.1'));
      release?.();
      return release !== undefined;
    });
    expect(results).toEqual([true, true, true, true, true, false]);
  });
});
