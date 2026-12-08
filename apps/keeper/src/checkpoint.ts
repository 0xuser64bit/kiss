import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { join } from 'node:path';
import {
  CHECKPOINT_BYTES,
  type CheckpointScope,
  decodeJournal,
  decodeSnapshot,
  encodeInvalidation,
  encodeSnapshot,
  type Invalidation,
  MAX_JOURNAL_RECORDS,
  type Snapshot,
} from './checkpoint-codec.ts';
import { type Coverage, coverageMatches, coverLifetime, type Range } from './coverage.ts';
import type { Watched } from './plan.ts';
import { addRange } from './sweep.ts';

export type CoverageStore = ReturnType<typeof createCoverageStore>;

export interface StoreLimits {
  /** Overridable only for tests; production uses MAX_JOURNAL_RECORDS. */
  maxJournalRecords?: number;
}

/** Trusted single-writer directory; state is coverage evidence, never authority or a receipt. */
export function createCoverageStore(dir: string, scope: CheckpointScope, limits: StoreLimits = {}) {
  const maxJournalRecords = limits.maxJournalRecords ?? MAX_JOURNAL_RECORDS;
  const snapshotPath = join(dir, 'snapshot.json');
  const journalPath = join(dir, 'journal.jsonl');
  let saved: Snapshot | undefined;
  let journal: Invalidation[] = [];
  let seq = 0;
  let error: string | null = null;
  let faults = 0;
  let usable = true;
  // Set when an invalidation could not be appended: the in-memory journal is at its limit, so the
  // drop never reached disk. The store must never again claim success (a later compaction would
  // write a snapshot that over-claims checked time); only a full recovery clears it.
  let truncated = false;
  let restored = 0;
  let queue = Promise.resolve();
  let latestCapture: Snapshot | undefined;
  // Public health and per-cover restoration read this conservative index, never C×journal work.
  let durableRecords = new Map<string, Coverage>();
  function applyInvalidation(j: Invalidation) {
    const r = durableRecords.get(j.address);
    if (!r || j.seq <= (saved?.seq ?? 0) || j.lifetime !== r.lifetime) return;
    durableRecords.set(r.address, {
      ...r,
      gaps: addRange(r.gaps, [Math.max(r.start, j.range[0]), Math.min(r.frontier, j.range[1])]),
    });
  }
  function rebuildDurable() {
    durableRecords = new Map((saved?.records ?? []).map((r) => [r.address, r]));
    for (const j of journal) applyInvalidation(j);
  }
  const fail = () => {
    error = 'coverage persistence failed';
    faults++;
  };
  // The journal overflowed: uncertainty we cannot represent was dropped. A snapshot built from the
  // remaining evidence would over-claim checked time, so discard the durable picture entirely.
  // Health stays closed and the next start does a full recovery (ADR 0018: valid state or a full
  // recovery, never fabricated gaps).
  const poison = () => {
    truncated = true;
    usable = false;
    fail();
    saved = undefined;
    journal = [];
    durableRecords = new Map();
    try {
      fs.rmSync(snapshotPath, { force: true });
      fs.rmSync(journalPath, { force: true });
      syncDir();
    } catch {
      fail();
    }
  };

  function syncDir() {
    const fd = fs.openSync(dir, 'r');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }
  function replace(path: string, text: string) {
    const temp = `${path}.${randomUUID()}.tmp`;
    let fd: number | undefined;
    try {
      fd = fs.openSync(temp, 'wx', 0o600);
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(temp, path);
      syncDir();
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
      if (fs.existsSync(temp)) fs.unlinkSync(temp); // only this operation's owned sibling
    }
  }
  function read(path: string): string | undefined {
    let fd: number;
    try {
      fd = fs.openSync(path, 'r');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.size > CHECKPOINT_BYTES) throw new Error('checkpoint too large');
      return fs.readFileSync(fd, 'utf8');
    } finally {
      fs.closeSync(fd);
    }
  }
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const text = read(snapshotPath);
    const lines = read(journalPath);
    saved = text === undefined ? undefined : decodeSnapshot(text, scope);
    if (saved && lines === undefined) throw new Error('missing coverage journal');
    journal = lines === undefined ? [] : decodeJournal(lines, scope);
    // A snapshot's sequence cannot depend on journal evidence that disappeared: covered records
    // may have been compacted already, so only records newer than the snapshot need replay.
    seq = Math.max(saved?.seq ?? 0, journal.at(-1)?.seq ?? 0);
    latestCapture = saved;
    rebuildDurable();
  } catch {
    saved = undefined;
    journal = [];
    usable = false;
    fail();
  }

  function durable(w: Watched, now: number): Coverage | undefined {
    const r = durableRecords.get(w.address.toBase58());
    if (!r || !usable || !saved || saved.at > now || !coverageMatches(r, w, now)) return undefined;
    return { ...r, gaps: [...r.gaps] };
  }
  return {
    durable,
    restore(w: Watched, now: number) {
      const r = durable(w, now);
      if (r) restored++;
      return r;
    },
    invalidate(w: Watched, range: Range) {
      // Bound the in-memory journal first: an unbounded array here is a memory-exhaustion vector
      // when persistence stays down (SECURITY.md, bounded memory during persistence failure). Once
      // the cap is hit, drop the record but keep the store closed to success forever: applyInvalidation
      // can no longer represent the missing uncertainty, so a later save must not certify it.
      if (truncated || journal.length >= maxJournalRecords) {
        // Poison the store: the dropped uncertainty was never applied, so neither this process nor a
        // restart may trust the durable picture. Fail health, stop writing, and remove the on-disk
        // state so a restart performs a full recovery instead of certifying a second nobody checked.
        poison();
        return;
      }
      const r: Invalidation = {
        version: 1,
        scope,
        seq: ++seq,
        address: w.address.toBase58(),
        lifetime: coverLifetime(w),
        range,
      };
      journal.push(r); // retain uncertainty even if the fsync fails; health must stay closed
      applyInvalidation(r);
      try {
        if (!usable) throw new Error('journal unavailable');
        const text = encodeInvalidation(r);
        const fd = fs.openSync(journalPath, 'a', 0o600);
        try {
          if (fs.fstatSync(fd).size + Buffer.byteLength(text) > CHECKPOINT_BYTES)
            throw new Error('journal too large');
          fs.writeFileSync(fd, text);
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        syncDir();
      } catch {
        fail();
      }
    },
    save(records: readonly Coverage[], now: number): Promise<void> {
      // Once poisoned, never write: a snapshot from the remaining evidence would certify time we
      // dropped. Health already fails; the operator must restart (full recovery) to resume.
      if (truncated) return queue;
      // Capture synchronously; later callbacks receive larger sequences and cannot be pruned.
      const base = latestCapture ?? saved;
      const byAddress = new Map(
        (base?.records ?? []).filter((r) => r.deadline >= now).map((r) => [r.address, r]),
      );
      // Absent covers have no fresh in-memory coverage: include their newer invalidations before
      // declaring the captured journal sequence included. Fresh records already include/recheck it.
      for (const j of journal) {
        const r = byAddress.get(j.address);
        if (!r || j.seq <= (base?.seq ?? 0) || j.lifetime !== r.lifetime) continue;
        byAddress.set(r.address, {
          ...r,
          gaps: addRange(r.gaps, [Math.max(r.start, j.range[0]), Math.min(r.frontier, j.range[1])]),
        });
      }
      for (const r of records) byAddress.set(r.address, r);
      const capture: Snapshot = {
        version: 1,
        scope,
        seq,
        at: now,
        records: [...byAddress.values()].map((r) => ({
          ...r,
          gaps: r.gaps.map(([a, b]) => [a, b] as const),
        })),
      };
      let text: string;
      try {
        text = encodeSnapshot(capture);
      } catch {
        fail();
        return queue;
      }
      latestCapture = capture;
      const capturedFaults = faults;
      queue = queue.then(() => {
        try {
          replace(snapshotPath, text);
          const remaining = journal.filter((r) => r.seq > capture.seq);
          const lines = remaining.map(encodeInvalidation).join('');
          if (Buffer.byteLength(lines) > CHECKPOINT_BYTES) throw new Error('journal too large');
          replace(journalPath, lines);
          journal = remaining;
          saved = capture;
          rebuildDurable();
          // A truncated journal can never be re-certified: the dropped seconds were never written,
          // so a successful compaction must not clear the error the truncation set.
          if (!truncated) usable = true;
          if (!truncated && faults === capturedFaults) error = null;
        } catch {
          fail();
        }
      });
      return queue;
    },
    health(now: number) {
      const ageSecs = saved ? now - saved.at : null;
      return {
        ok: error === null && ageSecs !== null && ageSecs >= 0 && ageSecs <= 10,
        ageSecs,
        restored,
        error,
      };
    },
  };
}
