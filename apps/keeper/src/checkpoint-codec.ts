import { createHash } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import type { Coverage, Range } from './coverage.ts';

export const CHECKPOINT_BYTES = 16 * 1024 * 1024;
const MAX_COVERS = 10_000;
const MAX_RANGES = 100_000;
export const MAX_JOURNAL_RECORDS = 100_000;
export interface CheckpointScope {
  genesis: string;
  programId: string;
  usdcMint: string;
}
export interface Snapshot {
  version: 1;
  scope: CheckpointScope;
  seq: number;
  at: number;
  records: Coverage[];
}
export interface Invalidation {
  version: 1;
  scope: CheckpointScope;
  seq: number;
  address: string;
  lifetime: string;
  range: Range;
}
const invalid = (): never => {
  throw new Error('invalid coverage checkpoint');
};
function object(x: unknown, keys: string[]): Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return invalid();
  const r = x as Record<string, unknown>;
  if (Object.keys(r).length !== keys.length || keys.some((k) => !Object.hasOwn(r, k))) invalid();
  return r;
}
const integer = (x: unknown, min = 0): number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min ? x : invalid();
function address(x: unknown): string {
  if (typeof x !== 'string' || x.length > 44) return invalid();
  try {
    if (new PublicKey(x).toBase58() === x) return x;
  } catch {
    /* invalid public value */
  }
  return invalid();
}
const lifetime = (x: unknown): string =>
  typeof x === 'string' && /^[a-f0-9]{64}$/.test(x) ? x : invalid();
function scope(x: unknown, want: CheckpointScope): CheckpointScope {
  const s = object(x, ['genesis', 'programId', 'usdcMint']);
  const result = {
    genesis: address(s.genesis),
    programId: address(s.programId),
    usdcMint: address(s.usdcMint),
  };
  if (
    result.genesis !== want.genesis ||
    result.programId !== want.programId ||
    result.usdcMint !== want.usdcMint
  )
    invalid();
  return result;
}
function range(x: unknown): Range {
  if (!Array.isArray(x) || x.length !== 2) return invalid();
  const from = integer(x[0]);
  const to = integer(x[1]);
  if (from > to) invalid();
  return [from, to];
}
function record(x: unknown, at: number): Coverage {
  const r = object(x, [
    'address',
    'lifetime',
    'start',
    'end',
    'deadline',
    'frontier',
    'gaps',
    'at',
  ]);
  const start = integer(r.start);
  const end = integer(r.end);
  const deadline = integer(r.deadline);
  const frontier = integer(r.frontier, start - 1);
  const savedAt = integer(r.at);
  if (
    start > end ||
    deadline <= end ||
    deadline - end > 86_400 ||
    frontier > end ||
    frontier > Math.max(start - 1, savedAt - 5) ||
    savedAt > at
  )
    invalid();
  if (!Array.isArray(r.gaps) || r.gaps.length > MAX_RANGES) return invalid();
  const gaps = r.gaps.map(range);
  let previous = start - 2;
  for (const [from, to] of gaps) {
    if (from < start || to > frontier || from <= previous + 1) invalid();
    previous = to;
  }
  return {
    address: address(r.address),
    lifetime: lifetime(r.lifetime),
    start,
    end,
    deadline,
    frontier,
    gaps,
    at: savedAt,
  };
}
const checksum = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function unwrap(text: string): unknown {
  if (Buffer.byteLength(text) > CHECKPOINT_BYTES) invalid();
  const r = object(JSON.parse(text), ['payload', 'checksum']);
  if (r.checksum !== checksum(r.payload)) invalid();
  return r.payload;
}
function wrap(payload: unknown): string {
  const text = JSON.stringify({ payload, checksum: checksum(payload) });
  if (Buffer.byteLength(text) > CHECKPOINT_BYTES) invalid();
  return text;
}
export function decodeSnapshot(text: string, want: CheckpointScope): Snapshot {
  const r = object(unwrap(text), ['version', 'scope', 'seq', 'at', 'records']);
  if (r.version !== 1 || !Array.isArray(r.records) || r.records.length > MAX_COVERS)
    return invalid();
  const at = integer(r.at);
  const records = r.records.map((x) => record(x, at));
  if (records.reduce((n, x) => n + x.gaps.length, 0) > MAX_RANGES) invalid();
  let previous = '';
  for (const x of records) {
    if (x.address <= previous) invalid();
    previous = x.address;
  }
  return { version: 1, scope: scope(r.scope, want), seq: integer(r.seq), at, records };
}
export function encodeSnapshot(s: Snapshot): string {
  const text = wrap({
    ...s,
    records: [...s.records].sort((a, b) =>
      a.address < b.address ? -1 : a.address > b.address ? 1 : 0,
    ),
  });
  decodeSnapshot(text, s.scope);
  return text;
}
export function encodeInvalidation(r: Invalidation): string {
  const line = `${wrap(r)}\n`;
  decodeJournal(line, r.scope);
  return line;
}
export function decodeJournal(text: string, want: CheckpointScope): Invalidation[] {
  if (Buffer.byteLength(text) > CHECKPOINT_BYTES || (text && !text.endsWith('\n'))) invalid();
  if (!text) return [];
  const lines = text.slice(0, -1).split('\n');
  if (lines.length > MAX_JOURNAL_RECORDS) invalid();
  let seq = 0;
  return lines.map((line) => {
    const r = object(unwrap(line), ['version', 'scope', 'seq', 'address', 'lifetime', 'range']);
    const next = integer(r.seq, 1);
    if (r.version !== 1 || next <= seq) invalid();
    seq = next;
    return {
      version: 1,
      scope: scope(r.scope, want),
      seq,
      address: address(r.address),
      lifetime: lifetime(r.lifetime),
      range: range(r.range),
    };
  });
}
