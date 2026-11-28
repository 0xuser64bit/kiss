// Display formatting. Amounts arrive as bigint base units; prices as floats for display only.

const grouped = (decimals: number) =>
  new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

/** USDC base units, e.g. 6_132_858n → "6.13"; `full` shows all six decimals. */
export function usdc(units: bigint, full = false): string {
  if (full) {
    const negative = units < 0n;
    const abs = negative ? -units : units;
    const whole = abs / 1_000_000n;
    const frac = (abs % 1_000_000n).toString().padStart(6, '0');
    return `${negative ? '-' : ''}${grouped(0).format(Number(whole))}.${frac}`;
  }
  return grouped(2).format(Number(units) / 1e6);
}

/** A USD price with the decimals its size calls for: $124.38, $84,790.12, $0.004123. */
/** A URL's host, or the raw string when the configured maker URL isn't one. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function price(value: number): string {
  if (!Number.isFinite(value)) return '–';
  const decimals = value >= 1 ? 2 : 6;
  return grouped(decimals).format(value);
}

/** A price's confidence interval to two significant figures: $0.0024, $0.061, $27. */
export function confidence(value: number): string {
  if (!Number.isFinite(value)) return '–';
  return `$${new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2 }).format(value)}`;
}

/** A probability as a percentage, with more digits as it gets small. */
export function percent(p: number): string {
  if (!Number.isFinite(p)) return '–';
  if (p <= 0) return '0%';
  if (p < 1e-6) return '< 0.0001%';
  const pct = p * 100;
  if (pct >= 10) return `${pct.toFixed(1)}%`;
  if (pct >= 0.1) return `${pct.toFixed(2)}%`;
  if (pct >= 0.001) return `${pct.toFixed(3)}%`;
  return `${pct.toFixed(4)}%`;
}

/** Signed distance from `from` to `to`, as a percentage of `from`: "−21.4%". */
export function distance(from: number, to: number): string {
  const d = ((to - from) / from) * 100;
  const sign = d > 0 ? '+' : d < 0 ? '−' : '';
  return `${sign}${Math.abs(d).toFixed(Math.abs(d) >= 10 ? 1 : 2)}%`;
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function utc(unix: number, withDate = false): string {
  const d = new Date(unix * 1000);
  const time = d.toISOString().slice(11, 19);
  return withDate ? `${d.toISOString().slice(0, 10)} ${time} UTC` : `${time} UTC`;
}

export function short(key: { toBase58(): string } | string, chars = 4): string {
  const s = typeof key === 'string' ? key : key.toBase58();
  return s.length <= chars * 2 + 1 ? s : `${s.slice(0, chars)}…${s.slice(-chars)}`;
}
