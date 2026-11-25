// A complete Kiss deployment on a local Surfpool validator, shared by `pnpm e2e:local` (a test run)
// and `pnpm dev:local` (a long-running stack for the web app). Everything is throwaway: fresh keys,
// a fresh tUSDC mint, a validator that forgets on exit.
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Deployment,
  encodePriceUpdate,
  FEEDS,
  fetchChainTime,
  KISS_PROGRAM_ID,
  type PriceTick,
  PYTH_RECEIVER,
  pushFeedAddress,
  toHex,
} from '@kiss/sdk';
import { Connection, Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { createMint, fund, waitFor, writeKeypair } from './lib.ts';
import { deposit, initialize } from './ops.ts';

export const ROOT = new URL('..', import.meta.url).pathname;
export const USDC = 1_000_000n;

/** Push-feed prices at exponent −8. ETH, which no local test moves, defaults to $2,600. */
export interface Prices {
  sol: bigint;
  eth?: bigint;
  btc: bigint;
}
export const DEFAULT_PRICES = {
  sol: 20_000_000_000n,
  eth: 260_000_000_000n,
  btc: 8_500_000_000_000n,
} as const satisfies Prices;

export interface StackOptions {
  /** Where logs and throwaway keys go. */
  dir: string;
  rpcPort: number;
  makerPorts: [number, number];
  keeperPort: number;
  /** Grace for the local Config; 60 s (the minimum) makes expiries quick to see. */
  graceSecs: number;
  makerMinDistanceBps: number;
  pushPollMs: number;
  keeperPollMs: number;
}

export interface Stack {
  connection: Connection;
  rpc: string;
  deployment: Deployment;
  admin: Keypair;
  mintAuthority: Keypair;
  mintAuthorityPath: string;
  makers: [Keypair, Keypair];
  keeper: Keypair;
  children: ChildProcess[];
  /** Writes both push feeds with these prices, published at the chain's now. */
  setPrices(prices: Prices, confBps?: number): Promise<void>;
  /** Calls a Surfpool cheatcode. */
  cheat(method: string, params: unknown[]): Promise<unknown>;
  log(name: string, lines?: number): string;
  stop(): void;
}

export function requireBuild() {
  const so = join(ROOT, 'target/deploy/kiss.so');
  if (!existsSync(so)) {
    console.error('Build the program first: pnpm program:build');
    process.exit(2);
  }
  return { so };
}

export async function startStack(
  o: StackOptions,
  onStep: (message: string) => void = () => {},
): Promise<Stack> {
  const { so } = requireBuild();
  mkdirSync(o.dir, { recursive: true });
  const children: ChildProcess[] = [];
  const rpc = `http://127.0.0.1:${o.rpcPort}`;
  const start = (
    name: string,
    command: string,
    args: string[],
    env: Record<string, string> = {},
  ) => {
    const out = openSync(join(o.dir, `${name}.log`), 'w');
    const child = spawn(command, args, {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', out, out],
    });
    children.push(child);
    return child;
  };
  const log = (name: string, lines = 15) => {
    try {
      return readFileSync(join(o.dir, `${name}.log`), 'utf8')
        .trim()
        .split('\n')
        .slice(-lines)
        .join('\n');
    } catch {
      return '(no log)';
    }
  };
  const stop = () => {
    for (const child of children) child.kill('SIGTERM');
  };
  const cheat = async (method: string, params: unknown[]) => {
    const res = await fetch(rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const body = (await res.json()) as { error?: unknown; result?: unknown };
    if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
    return body.result;
  };

  try {
    onStep('Surfpool: a local validator, offline');
    start('surfpool', 'surfpool', [
      'start',
      '--offline',
      '--no-tui',
      '--no-deploy',
      '--no-studio',
      '--port',
      String(o.rpcPort),
      '--ws-port',
      String(o.rpcPort + 1),
    ]);
    const connection = new Connection(rpc, 'confirmed');
    await waitFor('surfpool', async () => (await connection.getVersion())['solana-core'], 30_000);

    const [admin, mintAuthority, makerA, makerB, keeper] = Array.from({ length: 5 }, () =>
      Keypair.generate(),
    ) as [Keypair, Keypair, Keypair, Keypair, Keypair];
    for (const kp of [admin, mintAuthority, makerA, makerB, keeper]) {
      await connection.confirmTransaction(
        await connection.requestAirdrop(kp.publicKey, 100 * LAMPORTS_PER_SOL),
      );
    }

    // The keypair of the declared program id isn't in the repository, so the build is deployed under a
    // throwaway id and Surfpool clones it to the declared id, upgrade authority included.
    onStep('Deploy the program (upgradeable; the admin is its upgrade authority)');
    const staging = Keypair.generate();
    const deploy = start('deploy', 'solana', [
      'program',
      'deploy',
      so,
      '--program-id',
      writeKeypair(o.dir, 'program-staging', staging),
      '--keypair',
      writeKeypair(o.dir, 'admin', admin),
      '--url',
      rpc,
      '--commitment',
      'confirmed',
    ]);
    const code = await new Promise<number | null>((r) => deploy.on('exit', r));
    if (code !== 0) throw new Error(`deploy failed:\n${log('deploy')}`);
    await cheat('surfnet_cloneProgramAccount', [
      staging.publicKey.toBase58(),
      KISS_PROGRAM_ID.toBase58(),
    ]);

    onStep('tUSDC, funded makers, initialize, deposits');
    const mint = await createMint(connection, admin, mintAuthority.publicKey);
    const deployment: Deployment = { programId: KISS_PROGRAM_ID, usdcMint: mint };
    for (const m of [makerA, makerB]) {
      await fund(connection, admin, mint, mintAuthority, m.publicKey, 1_000n * USDC);
    }
    // The same calls `pnpm ops init` and `pnpm ops deposit` make on a real cluster.
    await initialize(connection, deployment, admin, {
      maxPayout: 1_000n * USDC,
      maxConfBps: 50,
      startDelaySecs: 3,
      graceSecs: o.graceSecs,
    });
    for (const m of [makerA, makerB]) await deposit(connection, deployment, m, 500n * USDC);

    const setPrices = async (prices: Prices, confBps = 0.2) => {
      const now = await fetchChainTime(connection);
      for (const [feed, price] of [
        [FEEDS['SOL/USD'], prices.sol],
        [FEEDS['ETH/USD'], prices.eth ?? DEFAULT_PRICES.eth],
        [FEEDS['BTC/USD'], prices.btc],
      ] as const) {
        const conf = (price * BigInt(Math.round(confBps * 100))) / 1_000_000n;
        const data = encodePriceUpdate({
          verification: { level: 'full' },
          feedId: feed,
          price,
          conf,
          expo: -8,
          publishTime: now,
          prevPublishTime: now - 1,
          emaPrice: price,
          emaConf: conf,
          postedSlot: 1n,
        });
        await cheat('surfnet_setAccount', [
          pushFeedAddress(feed).toBase58(),
          {
            lamports: 1_000_000_000,
            data: toHex(data),
            owner: PYTH_RECEIVER['pro-compatible'].toBase58(),
            executable: false,
          },
        ]);
      }
    };
    await setPrices(DEFAULT_PRICES);

    onStep('Start maker A (fixed σ 0.65), maker B (EWMA from σ 0.55) and the keeper');
    const common = {
      KISS_PROGRAM_ID: deployment.programId.toBase58(),
      USDC_MINT: mint.toBase58(),
      SOLANA_RPC_URL: rpc,
      PRICE_RPC_URL: rpc,
      MAKER_PRICE_SOURCE: 'push-feed',
      PYTH_API_KEY: '',
    };
    const makerDefs = [
      { name: 'A', kp: makerA, port: o.makerPorts[0], sigma: '0.65', mode: 'fixed' },
      { name: 'B', kp: makerB, port: o.makerPorts[1], sigma: '0.55', mode: 'ewma' },
    ];
    for (const m of makerDefs) {
      start(`maker-${m.name}`, process.execPath, ['apps/maker/src/main.ts'], {
        ...common,
        MAKER_NAME: m.name,
        MAKER_PORT: String(m.port),
        MAKER_KEYPAIR: writeKeypair(o.dir, `maker-${m.name}`, m.kp),
        MAKER_VOL_MODE: m.mode,
        MAKER_VOL_SOL: m.sigma,
        MAKER_MIN_DISTANCE_BPS: String(o.makerMinDistanceBps),
        MAKER_ALLOWED_ORIGINS: 'http://localhost:3000,http://127.0.0.1:3000',
      });
    }
    start('keeper', process.execPath, ['apps/keeper/src/main.ts'], {
      ...common,
      KEEPER_PORT: String(o.keeperPort),
      KEEPER_KEYPAIR: writeKeypair(o.dir, 'keeper', keeper),
      KEEPER_POLL_MS: String(o.keeperPollMs),
      KEEPER_PUSH_POLL_MS: String(o.pushPollMs),
      KEEPER_STATE_DIR: join(o.dir, 'keeper-state'),
    });
    for (const port of o.makerPorts) {
      await waitFor(
        `maker on ${port}`,
        async () => ((await fetch(`http://127.0.0.1:${port}/health`)).ok ? true : undefined),
        30_000,
      );
    }
    await waitFor(
      'keeper',
      async () => ((await fetch(`http://127.0.0.1:${o.keeperPort}/health`)).ok ? true : undefined),
      30_000,
    );

    return {
      connection,
      rpc,
      deployment,
      admin,
      mintAuthority,
      mintAuthorityPath: writeKeypair(o.dir, 'mint-authority', mintAuthority),
      makers: [makerA, makerB],
      keeper,
      children,
      setPrices,
      cheat,
      log,
      stop,
    };
  } catch (e) {
    stop();
    (e as Error).message += `\n--- surfpool ---\n${log('surfpool')}`;
    throw e;
  }
}

/** Integer fixed point at expo −8 from a tick. */
export const toExpo8 = (t: PriceTick) =>
  t.expo === -8 ? t.price : t.price * 10n ** BigInt(8 + t.expo);
