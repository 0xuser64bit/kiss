// Decimal prices to a feed's fixed point, exactly (PROTOCOL.md §6.2): a price with more decimals
// than the exponent allows is rejected, never rounded.

/** `toFixedPoint('183.20', -8)` is `18320000000n`. */
export function toFixedPoint(decimal: string, expo: number): bigint {
  if (!Number.isInteger(expo) || expo > 0 || expo < -18) throw new RangeError(`expo ${expo}`);
  const match = /^(\d+)(?:\.(\d+))?$/.exec(decimal.trim());
  if (!match) throw new RangeError(`not a positive decimal: ${decimal}`);
  const whole = match[1] ?? '0';
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  const places = -expo;
  if (fraction.length > places) {
    throw new RangeError(`${decimal} has more than ${places} decimals`);
  }
  return BigInt(whole + fraction.padEnd(places, '0'));
}

/** `formatFixedPoint(18320000000n, -8)` is `'183.2'`; `minDecimals` pads the fraction. */
export function formatFixedPoint(value: bigint, expo: number, minDecimals = 0): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(-expo + 1, '0');
  const cut = digits.length + expo;
  const whole = digits.slice(0, cut);
  const fraction = digits.slice(cut).replace(/0+$/, '').padEnd(minDecimals, '0');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** A fixed-point price as a float, for display and pricing only. */
export function fixedToNumber(value: bigint, expo: number): number {
  return Number(value) * 10 ** expo;
}

/** USDC base units to a decimal string with all six decimals: `100000000n` is `'100.000000'`. */
export function formatUsdc(units: bigint): string {
  return formatFixedPoint(units, -6, 6);
}

/** A decimal USDC amount to base units, exactly. */
export function parseUsdc(decimal: string): bigint {
  return toFixedPoint(decimal, -6);
}
