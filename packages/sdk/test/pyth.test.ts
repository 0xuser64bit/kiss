import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  decodePriceUpdate,
  FEEDS,
  feedSymbol,
  fromBase64,
  PYTH_RECEIVER,
  provesTouch,
  pushFeedAddress,
} from '../src/index.ts';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/sol-usd-push-feed.mainnet.json', import.meta.url), 'utf8'),
) as { address: string; owner: string; data: string; slot: number };

describe('Pyth', () => {
  it('derives the sponsored push-feed addresses seen on chain', () => {
    expect(pushFeedAddress(FEEDS['SOL/USD']).toBase58()).toBe(
      '7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE',
    );
    expect(pushFeedAddress(FEEDS['SOL/USD'], 'legacy').toBase58()).toBe(
      '7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE',
    );
    expect(pushFeedAddress(FEEDS['BTC/USD']).toBase58()).toBe(
      'APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5',
    );
    expect(pushFeedAddress(FEEDS['BTC/USD'], 'legacy').toBase58()).toBe(
      '4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo',
    );
    // Read at Full on devnet and mainnet, 3 Oct 2026.
    expect(pushFeedAddress(FEEDS['ETH/USD']).toBase58()).toBe(
      '7odryi4WfoMFHtv2eubdMgP1pqQMmdiXSK1N2tqZ2nRH',
    );
    expect(pushFeedAddress(FEEDS['ETH/USD'], 'legacy').toBase58()).toBe(
      '42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC',
    );
  });

  it('decodes a real mainnet PriceUpdateV2', () => {
    expect(fixture.address).toBe(pushFeedAddress(FEEDS['SOL/USD']).toBase58());
    expect(fixture.owner).toBe(PYTH_RECEIVER['pro-compatible'].toBase58());
    const update = decodePriceUpdate(fromBase64(fixture.data));
    expect(update.verification).toEqual({ level: 'full' });
    expect(update.feedId).toBe(FEEDS['SOL/USD']);
    expect(update.expo).toBe(-8);
    expect(update.price).toBeGreaterThan(0n);
    expect(update.conf * 10_000n).toBeLessThan(50n * update.price); // well inside the devnet limit
    expect(update.publishTime).toBeGreaterThan(1_790_000_000);
    expect(update.prevPublishTime).toBeLessThanOrEqual(update.publishTime);
    expect(Number(update.postedSlot)).toBeLessThanOrEqual(fixture.slot);
  });

  it('decodes a partially verified update', () => {
    const data = fromBase64(fixture.data);
    const partial = new Uint8Array(data.length);
    partial.set(data.subarray(0, 40));
    partial[40] = 0;
    partial[41] = 3;
    partial.set(data.subarray(41, 133), 42);
    const update = decodePriceUpdate(partial);
    expect(update.verification).toEqual({ level: 'partial', signatures: 3 });
    expect(update.feedId).toBe(FEEDS['SOL/USD']);
  });

  it('knows its feeds', () => {
    expect(feedSymbol(FEEDS['BTC/USD'].toUpperCase().replace('0X', '0x'))).toBe('BTC/USD');
    expect(feedSymbol('0x00')).toBeUndefined();
  });

  it('applies prove_touch’s rules', () => {
    const cover = {
      feedId: FEEDS['SOL/USD'],
      expo: -8,
      windowStart: 100,
      windowEnd: 200,
      maxConfBps: 50,
      direction: 'down' as const,
      barrier: 18_320_000_000n,
    };
    const update = {
      verification: { level: 'full' } as const,
      feedId: FEEDS['SOL/USD'],
      expo: -8,
      publishTime: 150,
      price: 18_320_000_000n,
      conf: 91_600_000n,
    };
    expect(provesTouch(update, cover)).toBe(true);
    expect(provesTouch({ ...update, conf: 91_600_001n }, cover)).toBe(false);
    expect(provesTouch({ ...update, price: 18_320_000_001n }, cover)).toBe(false);
    expect(provesTouch({ ...update, publishTime: 99 }, cover)).toBe(false);
    expect(provesTouch({ ...update, publishTime: 201 }, cover)).toBe(false);
    expect(provesTouch({ ...update, publishTime: 200 }, cover)).toBe(true);
    expect(provesTouch({ ...update, expo: -7 }, cover)).toBe(false);
    expect(provesTouch({ ...update, feedId: FEEDS['BTC/USD'] }, cover)).toBe(false);
    expect(
      provesTouch({ ...update, verification: { level: 'partial', signatures: 3 } }, cover),
    ).toBe(false);
    expect(provesTouch({ ...update, price: 0n, conf: 0n }, cover)).toBe(false);
    expect(provesTouch({ ...update, price: 18_400_000_000n }, { ...cover, direction: 'up' })).toBe(
      true,
    );
    expect(provesTouch(update, { ...cover, direction: 'up', barrier: 18_320_000_001n })).toBe(
      false,
    );
  });
});
