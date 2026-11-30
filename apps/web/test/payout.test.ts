import { describe, expect, it } from 'vitest';
import { payoutChoices } from '../src/lib/payout.ts';

const u = (n: number) => BigInt(n) * 1_000_000n;

describe('payoutChoices', () => {
  it('offers only presets the makers can actually quote', () => {
    const choices = payoutChoices(u(1_000), 100);
    expect(choices.presets).toEqual(['25', '100']);
    expect(choices.max).toBe(u(100));
  });

  it('adds larger presets as the maker cap rises', () => {
    expect(payoutChoices(u(1_000), 250).presets).toEqual(['25', '100', '250']);
    expect(payoutChoices(u(1_000), 5_000).presets).toEqual(['25', '100', '250', '500', '1,000']);
  });

  it('never offers more than the program allows', () => {
    const choices = payoutChoices(u(50), 1_000);
    expect(choices.max).toBe(u(50));
    expect(choices.presets).toEqual(['25']);
  });

  it('falls back to the program cap when the maker cap is unknown', () => {
    const choices = payoutChoices(u(250), undefined);
    expect(choices.max).toBe(u(250));
    expect(choices.presets).toEqual(['25', '100', '250']);
  });

  it('falls back to the maker cap while the program is still loading', () => {
    const choices = payoutChoices(undefined, 100);
    expect(choices.max).toBe(u(100));
    expect(choices.presets).toEqual(['25', '100']);
  });

  it('has no hard cap before either limit is known', () => {
    const choices = payoutChoices(undefined, undefined);
    expect(choices.max).toBeUndefined();
    expect(choices.presets).toEqual(['25', '100', '250', '500', '1,000']);
  });

  it('guarantees at least one preset when the cap is below 25 USDC', () => {
    const choices = payoutChoices(u(10), 100);
    expect(choices.presets).toEqual(['10']);
  });

  it('explains the binding limit in plain language', () => {
    expect(payoutChoices(u(1_000), 100).note).toContain('100 USDC');
    expect(payoutChoices(u(50), 100).note).toContain('program');
    expect(payoutChoices(undefined, undefined).note).toBe('');
  });
});
