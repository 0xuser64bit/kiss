import type { Direction } from './touch.ts';

/** The default trigger buffer β: the cover trips a little before the venue liquidates. */
export const DEFAULT_TRIGGER_BUFFER = 0.005;

/** The windows the UI reads out (PRICING.md §6). */
export const READOUT_WINDOWS: ReadonlyArray<{ label: string; seconds: number }> = [
  { label: '1 h', seconds: 3_600 },
  { label: '24 h', seconds: 86_400 },
  { label: '3 d', seconds: 259_200 },
  { label: '7 d', seconds: 604_800 },
];

export type Side = 'long' | 'short';

/** A long is covered by a `down` trigger at L·(1 + β); a short by an `up` trigger at L·(1 − β). */
export function triggerFor(
  liquidationPrice: number,
  side: Side,
  buffer: number = DEFAULT_TRIGGER_BUFFER,
): { barrier: number; direction: Direction } {
  if (!(liquidationPrice > 0) || !(buffer >= 0 && buffer < 1)) {
    throw new RangeError('triggerFor: need a positive price and 0 <= buffer < 1');
  }
  return side === 'long'
    ? { barrier: liquidationPrice * (1 + buffer), direction: 'down' }
    : { barrier: liquidationPrice * (1 - buffer), direction: 'up' };
}
