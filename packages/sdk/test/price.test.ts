import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  fixedToNumber,
  formatFixedPoint,
  formatUsdc,
  parseUsdc,
  toFixedPoint,
} from '../src/index.ts';

describe('fixed point (PROTOCOL.md §6.2)', () => {
  it('converts decimal prices exactly', () => {
    expect(toFixedPoint('183.20', -8)).toBe(18_320_000_000n);
    expect(toFixedPoint('183.2', -8)).toBe(18_320_000_000n);
    expect(toFixedPoint('0.00000001', -8)).toBe(1n);
    expect(toFixedPoint('84790.12345678', -8)).toBe(8_479_012_345_678n);
    expect(toFixedPoint('183', -8)).toBe(18_300_000_000n);
    expect(toFixedPoint('183.200000000', -8)).toBe(18_320_000_000n);
  });

  it('rejects more decimals than the exponent allows, never rounding', () => {
    expect(() => toFixedPoint('183.200000001', -8)).toThrow(/decimals/);
    expect(() => toFixedPoint('1.5', 0)).toThrow(/decimals/);
  });

  it('rejects anything but a plain positive decimal', () => {
    for (const bad of ['', '-1', '1e3', '1.', '.5', '0x10', '1,000', 'NaN']) {
      expect(() => toFixedPoint(bad, -8), bad).toThrow(RangeError);
    }
    expect(() => toFixedPoint('1', 2)).toThrow(RangeError);
  });

  it('formats back', () => {
    expect(formatFixedPoint(18_320_000_000n, -8)).toBe('183.2');
    expect(formatFixedPoint(18_320_000_000n, -8, 2)).toBe('183.20');
    expect(formatFixedPoint(1n, -8)).toBe('0.00000001');
    expect(formatFixedPoint(-5n, -2)).toBe('-0.05');
    expect(formatUsdc(100_000_000n)).toBe('100.000000');
    expect(formatUsdc(522_238n)).toBe('0.522238');
    expect(parseUsdc('0.522238')).toBe(522_238n);
    expect(fixedToNumber(18_320_000_000n, -8)).toBeCloseTo(183.2, 12);
  });

  it('round-trips', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 18n }),
        fc.integer({ min: -12, max: 0 }),
        (v, expo) => {
          expect(toFixedPoint(formatFixedPoint(v, expo), expo)).toBe(v);
        },
      ),
    );
  });
});
