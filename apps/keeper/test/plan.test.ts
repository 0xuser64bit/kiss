import { type CoverAccount, FEEDS, type PriceTick } from '@kiss/sdk';
import { Keypair } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  batches,
  coversToSettle,
  coversTrippedBy,
  isNotArmed,
  isProofRace,
  sendInBatches,
  solvencyAfter,
  type Watched,
} from '../src/plan.ts';

const cover = (over: Partial<CoverAccount> = {}): Watched => ({
  address: Keypair.generate().publicKey,
  cover: {
    maker: Keypair.generate().publicKey,
    buyer: Keypair.generate().publicKey,
    feedId: FEEDS['SOL/USD'],
    direction: 'down',
    barrier: 18_320_000_000n,
    expo: -8,
    windowStart: 1_000,
    windowEnd: 2_000,
    graceSecs: 600,
    maxConfBps: 50,
    payout: 100_000_000n,
    premium: 1_000_000n,
    nonce: 1n,
    status: 'armed',
    tripPrice: 0n,
    tripConf: 0n,
    tripPublishTime: 0,
    bump: 255,
    ...over,
  },
});
const tick = (over: Partial<PriceTick> = {}): PriceTick => ({
  feedId: FEEDS['SOL/USD'],
  price: 18_300_000_000n,
  conf: 1_000n,
  expo: -8,
  publishTime: 1_500,
  ...over,
});

describe('keeper planning (PROTOCOL.md §9)', () => {
  it('proves only covers the update trips, in window, before the deadline', () => {
    const down = cover();
    const up = cover({ direction: 'up', barrier: 18_000_000_000n });
    const otherFeed = cover({ feedId: FEEDS['BTC/USD'] });
    const notYet = cover({ windowStart: 1_600 });
    const tripped = cover({ status: 'tripped' });
    const far = cover({ barrier: 17_000_000_000n });
    const all = [down, up, otherFeed, notYet, tripped, far];
    expect(coversTrippedBy(tick(), all, 1_500)).toEqual([down, up]);
    expect(coversTrippedBy(tick({ conf: 10n ** 12n }), all, 1_500)).toEqual([]);
    // A late update still proves until window_end + grace, and never after.
    expect(coversTrippedBy(tick({ publishTime: 2_000 }), [down], 2_600)).toEqual([down]);
    expect(coversTrippedBy(tick({ publishTime: 2_000 }), [down], 2_601)).toEqual([]);
  });

  it('settles armed covers five seconds after grace', () => {
    const due = cover();
    expect(coversToSettle([due], 2_605)).toEqual([]);
    expect(coversToSettle([due], 2_606)).toEqual([due]);
    expect(coversToSettle([cover({ status: 'expired' })], 99_999)).toEqual([]);
  });

  it('batches', () => {
    expect(batches([1, 2, 3, 4, 5], 4)).toEqual([[1, 2, 3, 4], [5]]);
    expect(batches([], 4)).toEqual([]);
  });

  it('retries a failed batch one item at a time, so one bad item costs the others nothing', async () => {
    const sent: number[][] = [];
    const failed: Array<[number[], string]> = [];
    // 3 was already proven by someone else: any transaction containing it fails.
    await sendInBatches(
      [1, 2, 3, 4, 5],
      4,
      async (group) => {
        if (group.includes(3)) throw new Error('NotArmed');
        sent.push(group);
      },
      (group, e) => failed.push([group, (e as Error).message]),
    );
    expect(sent).toEqual([[1], [2], [4], [5]]);
    expect(failed).toEqual([[[3], 'NotArmed']]);
  });

  it('reports a single-item batch failure without retrying it', async () => {
    let attempts = 0;
    const failed: number[][] = [];
    await sendInBatches(
      [7],
      4,
      async () => {
        attempts += 1;
        throw new Error('boom');
      },
      (group) => failed.push(group),
    );
    expect(attempts).toBe(1);
    expect(failed).toEqual([[7]]);
  });

  it('recognizes a cover someone else already proved', () => {
    expect(isNotArmed(['Program log: AnchorError occurred. Error Code: NotArmed.'], null)).toBe(
      true,
    );
    expect(isNotArmed([], { InstructionError: [2, { Custom: 6021 }] })).toBe(true);
    expect(isNotArmed(['custom program error: 0x1785'], null)).toBe(true);
    expect(isNotArmed(['custom program error: 0x177d'], null)).toBe(false);
  });

  it('recognizes a push-feed race, by name, decimal code or hex', () => {
    expect(isProofRace(['Error Code: OutsideWindow.'], null)).toBe(true);
    expect(isProofRace(['Error Code: NotCrossed.'], null)).toBe(true);
    expect(isProofRace([], { InstructionError: [2, { Custom: 6026 }] })).toBe(true);
    expect(isProofRace([], { InstructionError: [2, { Custom: 6029 }] })).toBe(true);
    expect(isProofRace(['custom program error: 0x178a'], null)).toBe(true);
    expect(isProofRace(['custom program error: 0x178d'], null)).toBe(true);
    expect(isProofRace(['custom program error: 0x1785'], null)).toBe(false);
  });
});

describe('solvency verdict (reads are not atomic)', () => {
  it('ignores a single shortfall and flags one that repeats', () => {
    // A proof landing between the cover read and the vault read looks like a shortfall once.
    const first = solvencyAfter(false, 90n, 100n);
    expect(first).toEqual({ shortfall: true, solvent: true });
    expect(solvencyAfter(first.shortfall, 90n, 100n)).toEqual({ shortfall: true, solvent: false });
    expect(solvencyAfter(true, 100n, 100n)).toEqual({ shortfall: false, solvent: true });
    expect(solvencyAfter(false, 101n, 100n)).toEqual({ shortfall: false, solvent: true });
  });
});
