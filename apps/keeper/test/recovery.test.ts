import { expect, it } from 'vitest';
import { type Coverage, coverLifetime } from '../src/coverage.ts';
import { recoveryBudget } from '../src/recovery.ts';
import { watched } from './coverage-fixtures.ts';

const w = watched({ windowEnd: 2_000 });
const r: Coverage = {
  address: w.address.toBase58(),
  lifetime: coverLifetime(w),
  start: 1_000,
  end: 2_000,
  deadline: 2_600,
  frontier: 1_900,
  gaps: [],
  at: 1_950,
};

it('budgets durable tail plus additional outage time and history work', () => {
  const b = recoveryBudget([w], () => r, [], 1_950);
  // Durable frontier1900 =>1901..2000 with extra60s outage, 2 requests: 60+32.4+60.
  expect(b.requests).toBe(2);
  expect(b.requiredSecs).toBe(152.4);
  expect(b.atRisk).toBe(0);
});

it('does not spend unsaved progress as restart coverage', () => {
  const current = { ...r, frontier: 2_000, at: 2_005 };
  const b = recoveryBudget([w], () => r, [current], 2_010);
  expect(b.requests).toBe(2);
  expect(recoveryBudget([w], () => undefined, [current], 2_010).requests).toBe(17);
});

it('includes new in-memory gaps as well as durable unknown time', () => {
  expect(recoveryBudget([w], () => r, [{ ...r, gaps: [[1_010, 1_010]] }], 1_950).requests).toBe(3);
});

it('accumulates serial proof reserves for every earlier cover including busy ones', () => {
  const a = watched({ windowEnd: 2_000 });
  const b = watched({ windowEnd: 2_001 });
  const full = (x: typeof a): Coverage => ({
    ...r,
    address: x.address.toBase58(),
    lifetime: coverLifetime(x),
    end: x.cover.windowEnd,
    frontier: x.cover.windowEnd,
    deadline: x.cover.windowEnd + 600,
    at: 2_010,
  });
  const verdict = recoveryBudget([b, a], full, [], 2_430, { outageSecs: 60, proofSecs: 60 });
  expect(verdict.requests).toBe(0);
  expect(verdict.requiredSecs).toBe(180);
  expect(verdict.atRisk).toBe(1); // a needs120 <=170; b needs180 >171
});

it.each([
  { now: 2_447.6, want: 0 },
  { now: 2_447.601, want: 1 },
])('checks exact budget boundary', ({ now, want }) => {
  expect(recoveryBudget([w], () => r, [], now).atRisk).toBe(want);
});

it('marks cold one-day default-grace recovery as infeasible', () => {
  const day = watched();
  const b = recoveryBudget([day], () => undefined, [], 87_429);
  expect(b.requests).toBe(1_440);
  expect(b.atRisk).toBe(1);
});

it('rejects mismatched coverage and counts peers conservatively rather than assuming sharing', () => {
  const other = watched({ windowEnd: 2_000 });
  expect(recoveryBudget([w, other], () => r, [], 2_010).requests).toBe(19);
});
