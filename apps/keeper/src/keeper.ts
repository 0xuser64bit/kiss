// The keeper loop (PROTOCOL.md §9): watch armed covers, prove touches from each new price update,
// settle expiries, and check solvency. Stateless (ADR 0010): everything rebuilds from chain.
import {
  type CoverAccount,
  type Deployment,
  fetchChainTime,
  fetchCovers,
  fetchMakers,
  fetchVaultBalance,
  type Hermes,
  type HermesUpdate,
  type PriceTick,
  pushFeedAddress,
  readPushFeeds,
  streamHermes,
} from '@kiss/sdk';
import type { Logger } from '@kiss/sdk/node';
import type { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { proofInstructions, send, settleInstructions } from './chain.ts';
import {
  coversToSettle,
  coversTrippedBy,
  isNotArmed,
  sendInBatches,
  type Watched,
} from './plan.ts';
import { postAndProve, receiverFor } from './pyth-post.ts';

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
  log: Logger;
}

export interface KeeperHealth {
  ok: boolean;
  keeper: string;
  watched: number;
  lastTickAgeMs: number | null;
  lastProof: { signature: string; covers: string[]; at: string } | null;
  lastSettle: { signature: string; covers: string[]; at: string } | null;
  lastError: { message: string; at: string } | null;
  solvent: boolean | null;
  priceSource: 'hermes' | 'push-feed';
}

export function startKeeper(c: KeeperConfig) {
  // Deadlines are judged by the cluster's clock, as the program judges them; this machine's clock
  // can drift from it. The offset is refreshed every cycle.
  let clockOffset = 0;
  const now = () => Math.floor(Date.now() / 1000) + clockOffset;
  const armed = new Map<string, Watched>();
  const inFlight = new Set<string>();
  const lastPublish = new Map<string, number>();
  let lastTickAt: number | undefined;
  const health: KeeperHealth = {
    ok: true,
    keeper: c.keypair.publicKey.toBase58(),
    watched: 0,
    lastTickAgeMs: null,
    lastProof: null,
    lastSettle: null,
    lastError: null,
    solvent: null,
    priceSource: c.hermes ? 'hermes' : 'push-feed',
  };
  const fail = (event: string, e: unknown, fields: Record<string, unknown> = {}) => {
    const message = (e as Error).message ?? String(e);
    health.lastError = { message, at: new Date().toISOString() };
    c.log.error(event, { message, ...fields });
  };

  async function refresh() {
    clockOffset = (await fetchChainTime(c.connection)) - Math.floor(Date.now() / 1000);
    const covers = await fetchCovers(c.connection, c.deployment.programId, { status: 'armed' });
    armed.clear();
    for (const { address, cover } of covers) armed.set(address.toBase58(), { address, cover });
    health.watched = armed.size;
    // SECURITY.md, operational checks: vault ≥ Σ free + Σ armed payouts (≥: anyone can send USDC in).
    const [vault, makers] = await Promise.all([
      fetchVaultBalance(c.connection, c.deployment.programId),
      fetchMakers(c.connection, c.deployment.programId),
    ]);
    const owed =
      makers.reduce((s, m) => s + m.free, 0n) + covers.reduce((s, x) => s + x.cover.payout, 0n);
    health.solvent = vault >= owed;
    if (!health.solvent)
      c.log.error('insolvent', { vault, owed, action: 'pause fills with update_config' });
  }

  function forget(covers: readonly Watched[]) {
    for (const w of covers) {
      armed.delete(w.address.toBase58());
      inFlight.delete(w.address.toBase58());
    }
    health.watched = armed.size;
  }

  async function settleDue() {
    const due = coversToSettle(armed.values(), now()).filter(
      (w) => !inFlight.has(w.address.toBase58()),
    );
    for (const w of due) inFlight.add(w.address.toBase58());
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
      for (const w of due) inFlight.delete(w.address.toBase58());
    }
  }

  /** Proves every cover `tick` trips, with the account at `priceUpdate` or by posting `data`. */
  async function onTick(tick: PriceTick, source: { account: PublicKey } | { data: string[] }) {
    lastTickAt = Date.now();
    const tripped = coversTrippedBy(tick, armed.values(), now()).filter(
      (w) => !inFlight.has(w.address.toBase58()),
    );
    for (const w of tripped) inFlight.add(w.address.toBase58());
    const prove = async (group: Watched[]) => {
      const covers = group.map((w) => w.address.toBase58());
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
      health.lastProof = { signature, covers, at: new Date().toISOString() };
      c.log.info('proved', { signature, covers, price: tick.price, publishTime: tick.publishTime });
      forget(group);
    };
    try {
      await sendInBatches(tripped, c.batch, prove, (group, e) => {
        const logs = (e as { logs?: string[] }).logs;
        // Someone else proved it, or a push feed moved on before the transaction landed: normal.
        if (isNotArmed(logs, e)) forget(group);
        else
          c.log.warn('prove_failed', {
            covers: group.map((w) => w.address.toBase58()),
            message: (e as Error).message,
            logs: logs?.slice(-4),
          });
      });
    } finally {
      for (const w of tripped) inFlight.delete(w.address.toBase58());
    }
  }

  const timers: NodeJS.Timeout[] = [];
  const abort = new AbortController();
  const loop = async () => {
    try {
      await refresh();
      await settleDue();
    } catch (e) {
      fail('cycle_failed', e);
    }
  };
  void loop();
  timers.push(setInterval(loop, c.pollMs));

  // Push feeds on the program's cluster: keyless, and a valid proof account whenever they trip.
  const pollPush = async () => {
    try {
      const ticks = await readPushFeeds(c.connection, c.feeds);
      for (const tick of ticks.values()) {
        if (lastPublish.get(tick.feedId) === tick.publishTime) continue;
        lastPublish.set(tick.feedId, tick.publishTime);
        await onTick(tick, { account: pushFeedAddress(tick.feedId) });
      }
    } catch (e) {
      c.log.warn('push_feed', { message: (e as Error).message });
    }
  };
  void pollPush();
  timers.push(setInterval(pollPush, c.pushPollMs));

  // Hermes, when there is an API key: every ~400 ms tick, proven with that exact signed update.
  if (c.hermes) {
    void streamHermes(
      c.hermes,
      c.feeds,
      (update: HermesUpdate) => {
        for (const tick of update.ticks) void onTick(tick, { data: update.data });
      },
      (e) => c.log.warn('hermes', { message: e.message }),
      abort.signal,
    );
  }

  return {
    health(): KeeperHealth {
      return {
        ...health,
        lastTickAgeMs: lastTickAt === undefined ? null : Date.now() - lastTickAt,
      };
    },
    watched(): CoverAccount[] {
      return [...armed.values()].map((w) => w.cover);
    },
    stop() {
      abort.abort();
      for (const t of timers) clearInterval(t);
    },
  };
}
