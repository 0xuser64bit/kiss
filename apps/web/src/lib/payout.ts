// What the ticket can honestly offer. The program has a cluster cap; each maker has a quoting cap.
// The buyer should see the smaller of the two before they choose a payout, not after a refusal.
const BASE = [25, 100, 250, 500, 1_000] as const;
const USDC_UNITS = 1_000_000n;

const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const units = (usdc: number) => BigInt(Math.round(usdc)) * USDC_UNITS;
const human = (v: bigint) => group(Number(v / USDC_UNITS));

export interface PayoutChoices {
  max: bigint | undefined;
  presets: readonly string[];
  note: string;
}

/** Presets and the effective cap from the two limits, whichever binds first. */
export function payoutChoices(
  programMax: bigint | undefined,
  makerCapUsdc: number | undefined,
): PayoutChoices {
  const makerMax = makerCapUsdc === undefined ? undefined : units(makerCapUsdc);
  const max =
    programMax === undefined
      ? makerMax
      : makerMax === undefined
        ? programMax
        : programMax < makerMax
          ? programMax
          : makerMax;

  if (max === undefined) return { max: undefined, presets: BASE.map(group), note: '' };

  const presets = BASE.filter((p) => units(p) <= max).map(group);
  if (presets.length === 0 && max >= USDC_UNITS) presets.push(human(max));

  const note =
    programMax !== undefined && makerMax !== undefined && programMax < makerMax
      ? `The program caps a payout at ${human(programMax)} USDC on this cluster.`
      : makerMax !== undefined
        ? `Makers here cover up to ${human(makerMax)} USDC per cover.`
        : `The program caps a payout at ${human(programMax ?? 0n)} USDC on this cluster.`;

  return { max, presets, note };
}
