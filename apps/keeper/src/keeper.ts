// The keeper loop (PROTOCOL.md §9): watch armed covers, prove touches from each new price update,
// settle expiries, and check solvency. Chain is authoritative; coverage is durable (ADR 0018).
import {
  benchmarksRange,
  CLOCK_SYSVAR,
  coverFilters,
  type Deployment,
  decodeClock,
  decodeCover,
  decodeTokenAccount,
  fetchCovers,
  fetchMakers,
  type Hermes,
  type HermesUpdate,
  type PriceTick,
  proofDeadline,
  pushFeedAddress,
  readPushFeeds,
  streamHermes,
  vaultPda,
  watchPushFeeds,
} from '@kiss/sdk';
import type { Logger } from '@kiss/sdk/node';
import type { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { proofInstructions, send, settleInstructions } from './chain.ts';
import type { CoverageStore } from './checkpoint.ts';
import { coverLifetime } from './coverage.ts';
import {
  coversToSettle,
  coversTrippedBy,
  isNotArmed,
  isProofRace,
  sendInBatches,
  solvencyAfter,
  type Watched,
} from './plan.ts';
import { postAndProve, receiverFor } from './pyth-post.ts';
import { type RecoveryLimits, recoveryBudget } from './recovery.ts';
import { createSweeper } from './sweep.ts';

/** Below this the keeper warns every cycle; below NO_FEES_SOL it can't prove, and /health says so. */
const LOW_FEES_SOL = 0.05;
const NO_FEES_SOL = 0.01;
/** After a failed proof a cover rests this long, doubling to the cap, so a payout that can't land
 * (a frozen USDC account, an empty fee wallet) doesn't cost a post on every Hermes tick. */
const BACKOFF_MS = 5_000;
const BACKOFF_CAP_MS = 600_000;
/** Keep rest from consuming the last retry opportunity; confirmation can still take longer. */
const RETRY_MARGIN_MS = 1_000;

export interface KeeperConfig {
  connection: Connection;
  deployment: Deployment;
  keypair: Keypair;
  feeds: readonly string[];
  pollMs: number;
  pushPollMs: number;
  batch: number;
  priorityMicroLamports: number;
  hermes?: Hermes;
  /** Benchmarks, with the same key: turns on the sweep (PROTOCOL.md §9). */
  benchmarks?: Hermes;
  coverage?: CoverageStore;
  recoveryLimits?: RecoveryLimits;
  log: Logger;
}

export interface KeeperHealth {
  ok: boolean;
  keeper: string;
  watched: number;
  /** Since the last successful price read (a push-feed poll or a Hermes update). */
  lastTickAgeMs: number;
  /** Since the last successful chain cycle (covers, clock and solvency read). */
  lastCycleAgeMs: number;
  lastProof: {
    signature: string;
    covers: string[];
    at: string;
    origin: 'live' | 'history';
  } | null;
  lastSettle: { signature: string; covers: string[]; at: string } | null;
  lastError: { message: string; at: string } | null;
  solvent: boolean | null;
  /** The keeper pays every proof's and settlement's fee; null before the first read. */
  feeBalanceSol: number | null;
  priceSource: 'hermes' | 'push-feed';
  /** Unchecked seconds across armed covers; null without a Pyth key (no sweep). */
  sweep: {
    backlogSecs: number;
    expiredUncheckedSecs: number;
    persistence: ReturnType<CoverageStore['health']>;
    recovery: ReturnType<typeof recoveryBudget>;
  } | null;
}

export function startKeeper(c: KeeperConfig) {
  // Deadlines are judged by the cluster's clock, as the program judges them; this machine's clock
  // can drift from it. The offset is refreshed every cycle.
  let clockOffset = 0;
  let clockReady = false;
  const now = () => Math.floor(Date.now() / 1000) + clockOffset;
  const armed = new Map<string, Watched>();
  const announced = new Map<string, { w: Watched; at: number }>();
  const inFlight = new Set<string>();
  const lifetimeKey = (w: Watched) => `${w.address.toBase58()}:${coverLifetime(w)}`;
  const abort = new AbortController();
  // Both start at launch, so a keeper that never reads anything turns unhealthy after a minute.
  let lastTickAt = Date.now();
  let lastCycleAt = Date.now();
  let shortfall = false;
  const health: Omit<KeeperHealth, 'ok' | 'lastTickAgeMs' | 'lastCycleAgeMs' | 'sweep'> = {
    keeper: c.keypair.publicKey.toBase58(),
    watched: 0,
    lastProof: null,
    lastSettle: null,
    lastError: null,
    solvent: null,
    feeBalanceSol: null,
    priceSource: c.hermes ? 'hermes' : 'push-feed',
  };
  const fail = (event: string, e: unknown, fields: Record<string, unknown> = {}) => {
    const message = (e as Error).message ?? String(e);
    // /health is public, and an RPC error can quote a keyed provider URL.
    health.lastError = { message: c.log.redact(message), at: new Date().toISOString() };
    c.log.error(event, { message, ...fields });
  };

  async function refresh() {
    const covers = await fetchCovers(c.connection, c.deployment.programId, { status: 'armed' });
    // One read for the clock, the vault and the keeper's own balance; the makers beside it.
    // SECURITY.md, operational checks: vault ≥ Σ free + Σ armed payouts (≥: anyone can send USDC in).
    const [[clock, vaultInfo, self], makers] = await Promise.all([
      c.connection.getMultipleAccountsInfo([
        CLOCK_SYSVAR,
        vaultPda(c.deployment.programId),
        c.keypair.publicKey,
      ]),
      fetchMakers(c.connection, c.deployment.programId),
    ]);
    if (!clock) throw new Error('no Clock sysvar');
    clockOffset = decodeClock(clock.data) - Math.floor(Date.now() / 1000);
    clockReady = true;
    armed.clear();
    for (const { address, cover } of covers) armed.set(address.toBase58(), { address, cover });
    // A lagging answer can omit an announcement or contain its prior same-PDA lifetime.
    // A refill follows terminal close, so its window starts after the prior window ended.
    for (const [key, { w, at }] of announced) {
      const polled = armed.get(key);
      if (Date.now() - at > 60_000) announced.delete(key);
      else if (!polled || w.cover.windowStart > polled.cover.windowStart) armed.set(key, w);
    }
    for (const w of armed.values()) sweeper?.watch(w);
    sweeper?.retain(new Set(armed.keys()));
    health.watched = armed.size;
    const vault = vaultInfo ? decodeTokenAccount(vaultInfo.data).amount : 0n;
    health.feeBalanceSol = (self?.lamports ?? 0) / 1e9;
    if (health.feeBalanceSol < LOW_FEES_SOL) {
      c.log.warn('low_fees', { sol: health.feeBalanceSol, action: 'send the keeper SOL' });
    }
    const owed =
      makers.reduce((s, m) => s + m.free, 0n) + covers.reduce((s, x) => s + x.cover.payout, 0n);
    const verdict = solvencyAfter(shortfall, vault, owed);
    shortfall = verdict.shortfall;
    health.solvent = verdict.solvent;
    if (!verdict.solvent) c.log.error('insolvent', { vault, owed, action: 'pnpm ops pause --yes' });
    else if (shortfall) c.log.warn('shortfall_once', { vault, owed, action: 'rechecking' });
    lastCycleAt = Date.now();
  }

  function forget(covers: readonly Watched[]) {
    for (const w of covers) {
      const current = armed.get(w.address.toBase58());
      if (current && lifetimeKey(current) !== lifetimeKey(w)) continue;
      armed.delete(w.address.toBase58());
      announced.delete(w.address.toBase58());
      inFlight.delete(lifetimeKey(w));
      resting.delete(lifetimeKey(w));
    }
    sweeper?.retain(new Set(armed.keys()));
    health.watched = armed.size;
  }

  // Covers resting after a failed proof, until the time in `until`.
  const resting = new Map<string, { until: number; wait: number }>();
  const latestRetryAt = (w: Watched) =>
    (proofDeadline(w.cover) - clockOffset) * 1_000 - RETRY_MARGIN_MS;
  const busy = (w: Watched) => {
    const key = lifetimeKey(w);
    // Re-evaluate the cap after clock refreshes too: an old rest cannot hide the last opportunity.
    return (
      inFlight.has(key) || Math.min(resting.get(key)?.until ?? 0, latestRetryAt(w)) > Date.now()
    );
  };
  const rest = (w: Watched) => {
    const key = lifetimeKey(w);
    const wait = Math.min((resting.get(key)?.wait ?? BACKOFF_MS / 2) * 2, BACKOFF_CAP_MS);
    resting.set(key, { until: Math.min(Date.now() + wait, latestRetryAt(w)), wait });
  };

  async function settleDue() {
    const due = coversToSettle(armed.values(), now()).filter((w) => !inFlight.has(lifetimeKey(w)));
    for (const w of due) inFlight.add(lifetimeKey(w));
    try {
      await sendInBatches(
        due,
        c.batch,
        async (group) => {
          const signature = await send(
            c.connection,
            c.keypair,
            settleInstructions(c.deployment.programId, group),
            c.priorityMicroLamports,
          );
          const covers = group.map((w) => w.address.toBase58());
          health.lastSettle = { signature, covers, at: new Date().toISOString() };
          c.log.info('settled', { signature, covers });
          forget(group);
        },
        (group, e) => {
          if (isNotArmed((e as { logs?: string[] }).logs, e)) forget(group);
          else fail('settle_failed', e, { covers: group.map((w) => w.address.toBase58()) });
        },
      );
    } finally {
      for (const w of due) inFlight.delete(lifetimeKey(w));
    }
  }

  /**
   * Proves `covers` with `tick`, read from the account at `priceUpdate` or posted from `data`, in
   * batches. Resolves to the covers whose proof failed for a reason other than someone else's
   * proof: they rest a while, and the sweep re-checks the second.
   */
  async function prove(
    tick: PriceTick,
    source: { account: PublicKey } | { data: string[] },
    covers: Watched[],
    origin: 'live' | 'history',
  ): Promise<Watched[]> {
    const failed: Watched[] = [];
    for (const w of covers) inFlight.add(lifetimeKey(w));
    const send1 = async (group: Watched[]) => {
      const keys = group.map((w) => w.address.toBase58());
      let signatures: string[];
      if ('account' in source) {
        const ixs = await proofInstructions(
          c.connection,
          c.deployment,
          c.keypair.publicKey,
          source.account,
          group,
        );
        signatures = [await send(c.connection, c.keypair, ixs, c.priorityMicroLamports)];
      } else {
        signatures = await postAndProve(
          receiverFor(c.connection, c.keypair),
          c.connection,
          c.deployment,
          c.keypair,
          source.data,
          tick.feedId,
          group,
          c.priorityMicroLamports,
        );
      }
      const signature = signatures.at(-1) ?? '';
      health.lastProof = { signature, covers: keys, at: new Date().toISOString(), origin };
      c.log.info('proved', {
        signature,
        covers: keys,
        price: tick.price,
        publishTime: tick.publishTime,
        origin,
      });
      forget(group);
    };
    try {
      await sendInBatches(covers, c.batch, send1, (group, e) => {
        const logs = (e as { logs?: string[] }).logs;
        // Someone else proved it: normal.
        if (isNotArmed(logs, e)) {
          forget(group);
          return;
        }
        failed.push(...group);
        // A push feed that moved on before the transaction landed is a race, not a fault.
        const raced = isProofRace(logs, e);
        if (!raced) for (const w of group) rest(w);
        c.log.warn('prove_failed', {
          covers: group.map((w) => w.address.toBase58()),
          origin,
          message: (e as Error).message,
          logs: logs?.slice(-4),
        });
      });
    } finally {
      for (const w of covers) inFlight.delete(lifetimeKey(w));
    }
    return failed;
  }

  // Proofs started from a stream callback run detached, but a graceful stop must not cut off a
  // transaction already in flight: track them so stop() can await them before the final save.
  const running = new Set<Promise<void>>();
  const track = (p: Promise<void>) => {
    running.add(p);
    void p.finally(() => running.delete(p));
  };

  /** Proves every cover `tick` trips, with the account at `priceUpdate` or by posting `data`. */
  async function onTick(tick: PriceTick, source: { account: PublicKey } | { data: string[] }) {
    if (!clockReady || abort.signal.aborted) return;
    const tripped = coversTrippedBy(tick, armed.values(), now()).filter((w) => !busy(w));
    if (tripped.length === 0) return;
    // Push-feed proofs also reopen durable coverage before their account/proof IO starts.
    sweeper?.onFailedProof(tripped, tick.publishTime);
    const failed = await prove(tick, source, tripped, 'live');
    sweeper?.onFailedProof(failed, tick.publishTime);
  }

  // Durable progress limits short-restart replay; cold/overloaded recovery is still best-effort.
  const benchmarks = c.benchmarks;
  const sweeper = benchmarks
    ? createSweeper({
        fetchRange: (feedId, from, seconds) => benchmarksRange(benchmarks, [feedId], from, seconds),
        prove: async (update, tick, covers) => {
          if (abort.signal.aborted) return covers;
          const ready = covers.filter((w) => !busy(w));
          const failed = await prove(tick, { data: update.data }, ready, 'history');
          return [...failed, ...covers.filter((w) => !ready.includes(w))];
        },
        armed: () => [...armed.values()].filter((w) => !busy(w)),
        now,
        restore: c.coverage?.restore,
        invalidate: c.coverage?.invalidate,
      })
    : undefined;

  // New covers also arrive over a websocket as they're filled, so a touch in a cover's first seconds
  // isn't lost waiting for the next poll. The poll stays the source of truth; if the RPC has no
  // websocket, nothing but the latency changes.
  const subscription = c.connection.onProgramAccountChange(
    c.deployment.programId,
    ({ accountId, accountInfo }) => {
      try {
        const cover = decodeCover(accountInfo.data);
        if (abort.signal.aborted || cover.status !== 'armed') return;
        const w = { address: accountId, cover };
        const previous = armed.get(accountId.toBase58());
        if (previous && coverLifetime(previous) === coverLifetime(w)) return;
        armed.set(accountId.toBase58(), w);
        announced.set(accountId.toBase58(), { w, at: Date.now() });
        if (clockReady) sweeper?.watch(w);
        health.watched = armed.size;
      } catch (e) {
        c.log.warn('cover_notification', { message: (e as Error).message });
      }
    },
    { commitment: 'confirmed', filters: coverFilters({ status: 'armed' }) },
  );

  const timers: NodeJS.Timeout[] = [];
  let cycle: Promise<void> | undefined;
  const cycleOnce = async () => {
    try {
      await refresh();
      if (!abort.signal.aborted) await settleDue();
    } catch (e) {
      fail('cycle_failed', e);
    }
  };
  const loop = () => {
    if (!cycle && !abort.signal.aborted)
      cycle = cycleOnce().finally(() => {
        cycle = undefined;
      });
    return cycle;
  };
  const initialCycle = loop();
  timers.push(setInterval(loop, c.pollMs));

  // Push feeds on the program's cluster: keyless, and a valid proof account whenever they trip. A
  // subscription hears each update as the cluster confirms it; the poll is the fallback for a
  // dropped socket, and what keeps /health current while a feed is still (ETH/USD on mainnet:
  // ~255 s; devnet: ~5 minutes; RESEARCH.md §1).
  const onPushTick = async (tick: PriceTick) => {
    // The account is still a valid proof on later polls. Retry after a failure or a late cover
    // notification; inFlight and the per-cover backoff already prevent duplicate submissions.
    await onTick(tick, { account: pushFeedAddress(tick.feedId) });
  };
  const unwatch = watchPushFeeds(c.connection, c.feeds, (tick) => track(onPushTick(tick)));
  const pollPush = () =>
    track(
      (async () => {
        try {
          const ticks = await readPushFeeds(c.connection, c.feeds);
          // A successful read counts even when the feed hasn't moved.
          lastTickAt = Date.now();
          for (const tick of ticks.values()) await onPushTick(tick);
        } catch (e) {
          c.log.warn('push_feed', { message: (e as Error).message });
        }
      })(),
    );
  void initialCycle?.then(pollPush);
  timers.push(setInterval(pollPush, c.pushPollMs));

  // Hermes, when there is an API key: every ~400 ms tick, proven with that exact signed update.
  if (c.hermes) {
    void streamHermes(
      c.hermes,
      c.feeds,
      (update: HermesUpdate) => {
        lastTickAt = Date.now();
        for (const tick of update.ticks) {
          if (!clockReady || abort.signal.aborted) continue;
          // Covers mid-proof or resting skip this tick: it stays unchecked for them.
          const skipped = [...armed.values()].filter(
            (w) => w.cover.feedId === tick.feedId && busy(w),
          );
          const crossings = coversTrippedBy(tick, armed.values(), now());
          sweeper?.onLiveTick(tick.feedId, tick.publishTime, armed.values(), [
            ...skipped,
            ...crossings,
          ]);
          track(onTick(tick, { data: update.data }));
        }
      },
      (e) => c.log.warn('hermes', { message: e.message }),
      abort.signal,
    );
  }

  // One Benchmarks request at most every 1.2 s: within Pyth's 10 per 10 s per IP.
  let sweepTimer: NodeJS.Timeout | undefined;
  let sweeping: Promise<void> | undefined;
  const sweep = () => {
    sweeping = (async () => {
      let worked = false;
      try {
        worked = clockReady ? ((await sweeper?.step()) ?? false) : false;
      } catch (e) {
        c.log.warn('sweep', { message: (e as Error).message });
      }
      if (!abort.signal.aborted) sweepTimer = setTimeout(sweep, worked ? 1_200 : 5_000);
    })();
    return sweeping;
  };
  if (sweeper) sweepTimer = setTimeout(sweep, 5_000);
  const save = async () => {
    if (clockReady && sweeper && c.coverage) await c.coverage.save(sweeper.snapshot(), now());
  };
  if (sweeper) {
    void initialCycle?.then(save);
    timers.push(
      setInterval(() => {
        void save();
      }, 5_000),
    );
  }

  return {
    /** Unhealthy when insolvent, or when prices or chain reads have failed for a minute. */
    health(): KeeperHealth {
      const lastTickAgeMs = Date.now() - lastTickAt;
      const lastCycleAgeMs = Date.now() - lastCycleAt;
      const persistence = c.coverage?.health(now()) ?? {
        ok: false,
        ageSecs: null,
        restored: 0,
        error: 'coverage persistence unavailable',
      };
      const recovery = recoveryBudget(
        armed.values(),
        c.coverage?.durable ?? (() => undefined),
        sweeper?.snapshot() ?? [],
        now(),
        c.recoveryLimits,
      );
      const ok =
        health.solvent !== false &&
        lastTickAgeMs < 60_000 &&
        lastCycleAgeMs < 60_000 &&
        (health.feeBalanceSol ?? 1) >= NO_FEES_SOL &&
        (!sweeper || (clockReady && persistence.ok && recovery.atRisk === 0));
      return {
        ...health,
        ok,
        lastTickAgeMs,
        lastCycleAgeMs,
        sweep: sweeper
          ? {
              backlogSecs: sweeper.backlog(),
              expiredUncheckedSecs: sweeper.expiredUncheckedSecs(),
              persistence,
              recovery,
            }
          : null,
      };
    },
    async stop() {
      abort.abort();
      unwatch();
      await c.connection.removeProgramAccountChangeListener(subscription);
      for (const t of timers) clearInterval(t);
      clearTimeout(sweepTimer);
      await cycle;
      // Aborting stops new work, but a proof or a sweep step already in flight must be allowed to
      // finish (or fail) before the final save, so the durable picture includes whatever landed.
      await Promise.allSettled([...running, sweeping].filter((p): p is Promise<void> => !!p));
      await save();
    },
  };
}
