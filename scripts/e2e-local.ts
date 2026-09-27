// pnpm e2e:local: the whole system on a local Surfpool validator, with no external accounts.
//
// Deploys the real program, runs maker A, maker B and the keeper as separate processes from
// their production entry points, and drives a buyer through a quote race, a fill, a touch the
// keeper proves, and an expiry the keeper settles. After every step it checks solvency (I1) to
// the unit from chain reads.
//
// The one synthetic input is the price: a local validator has no Pyth publishers, so the run
// writes the SOL/USD and BTC/USD push-feed accounts itself (`surfnet_setAccount`), in exactly the
// layout the Pyth receiver writes. Makers price from them and the keeper proves with them.
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  associatedTokenAddress,
  coverPda,
  type Deployment,
  encodePriceUpdate,
  FEEDS,
  fetchChainTime,
  fetchConfig,
  fetchCover,
  fetchMaker,
  fillInstructions,
  initializeIx,
  KISS_PROGRAM_ID,
  makerDepositIx,
  PYTH_RECEIVER,
  pushFeedAddress,
  type QuoteRequest,
  type QuoteResponse,
  toHex,
  type VerifiedQuote,
  verifyQuote,
} from '@kiss/sdk';
import { Connection, Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js';
import {
  createMint,
  fund,
  send,
  solvency,
  tokenBalance,
  usd,
  waitFor,
  writeKeypair,
} from './lib.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const RPC_PORT = 18_899;
const RPC = `http://127.0.0.1:${RPC_PORT}`;
const MAKERS = [
  { name: 'A', port: 18_787, sigma: '0.65', mode: 'fixed' },
  { name: 'B', port: 18_788, sigma: '0.55', mode: 'ewma' },
] as const;
const KEEPER_PORT = 18_790;
const USDC = 1_000_000n;

const so = join(ROOT, 'target/deploy/kiss.so');
const programKeypair = join(ROOT, 'target/deploy/kiss-keypair.json');
if (!existsSync(so) || !existsSync(programKeypair)) {
  console.error('Build the program first: pnpm program:build');
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), 'kiss-e2e-'));
const children: ChildProcess[] = [];
const signatures: Record<string, string> = {};
let failed = false;

function start(name: string, command: string, args: string[], env: Record<string, string> = {}) {
  const log = openSync(join(dir, `${name}.log`), 'w');
  const child = spawn(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', log, log],
  });
  children.push(child);
  return child;
}

function logTail(name: string, lines = 15): string {
  try {
    return readFileSync(join(dir, `${name}.log`), 'utf8')
      .trim()
      .split('\n')
      .slice(-lines)
      .join('\n');
  } catch {
    return '(no log)';
  }
}

function step(message: string) {
  console.log(`\n▸ ${message}`);
}

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(`check failed: ${message}`);
  console.log(`  ✓ ${message}`);
}

async function cheat(method: string, params: unknown[]) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const body = (await res.json()) as { error?: unknown; result?: unknown };
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}

async function main() {
  step('Surfpool: a local validator, offline');
  start('surfpool', 'surfpool', [
    'start',
    '--offline',
    '--no-tui',
    '--no-deploy',
    '--no-studio',
    '--port',
    String(RPC_PORT),
    '--ws-port',
    String(RPC_PORT + 1),
  ]);
  const connection = new Connection(RPC, 'confirmed');
  await waitFor('surfpool', async () => (await connection.getVersion())['solana-core'], 30_000);

  const [admin, mintAuthority, makerA, makerB, buyer, keeper] = Array.from({ length: 6 }, () =>
    Keypair.generate(),
  ) as [Keypair, Keypair, Keypair, Keypair, Keypair, Keypair];
  const makerKeys = [makerA, makerB];
  for (const kp of [admin, mintAuthority, makerA, makerB, buyer, keeper]) {
    await connection.confirmTransaction(
      await connection.requestAirdrop(kp.publicKey, 100 * LAMPORTS_PER_SOL),
    );
  }

  step('Deploy the program (upgradeable; the admin is its upgrade authority)');
  const deploy = start('deploy', 'solana', [
    'program',
    'deploy',
    so,
    '--program-id',
    programKeypair,
    '--keypair',
    writeKeypair(dir, 'admin', admin),
    '--url',
    RPC,
    '--commitment',
    'confirmed',
  ]);
  const code = await new Promise<number | null>((r) => deploy.on('exit', r));
  if (code !== 0) throw new Error(`deploy failed:\n${logTail('deploy')}`);
  check(
    Boolean(await connection.getAccountInfo(KISS_PROGRAM_ID)),
    `program ${KISS_PROGRAM_ID.toBase58()} deployed`,
  );

  step('tUSDC, funded makers and buyer, initialize, deposits');
  const mint = await createMint(connection, admin, mintAuthority.publicKey);
  const d: Deployment = { programId: KISS_PROGRAM_ID, usdcMint: mint };
  const makerUsdc = [];
  for (const m of makerKeys)
    makerUsdc.push(await fund(connection, admin, mint, mintAuthority, m.publicKey, 1_000n * USDC));
  const buyerUsdc = await fund(
    connection,
    admin,
    mint,
    mintAuthority,
    buyer.publicKey,
    100n * USDC,
  );
  signatures.initialize = await send(connection, admin, [
    initializeIx(d, admin.publicKey, {
      maxPayout: 1_000n * USDC,
      maxConfBps: 50,
      startDelaySecs: 3,
      graceSecs: 60,
    }),
  ]);
  const config = await fetchConfig(connection, d.programId);
  check(
    config?.usdcMint.equals(mint) === true && config.graceSecs === 60,
    'Config written by initialize',
  );
  for (const [i, m] of makerKeys.entries()) {
    await send(connection, m, [makerDepositIx(d, m.publicKey, makerUsdc[i] as never, 500n * USDC)]);
  }
  check(
    (await fetchMaker(connection, d.programId, makerA.publicKey))?.free === 500n * USDC,
    'maker A free 500',
  );
  await assertSolvent(connection, d, 'after deposits');

  // The price pump: every second, both push feeds at the current price, published "now".
  let spot = 20_000_000_000n; // $200.00, expo −8
  const pump = async () => {
    const now = await fetchChainTime(connection);
    for (const [feed, price] of [
      [FEEDS['SOL/USD'], spot],
      [FEEDS['BTC/USD'], 8_500_000_000_000n],
    ] as const) {
      const data = encodePriceUpdate({
        verification: { level: 'full' },
        feedId: feed,
        price,
        conf: price / 50_000n, // 0.2 bp
        expo: -8,
        publishTime: now,
        prevPublishTime: now - 1,
        emaPrice: price,
        emaConf: price / 50_000n,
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
  await pump();
  const pumping = setInterval(() => void pump().catch(() => {}), 1_000);

  step('Start maker A (fixed σ 0.65), maker B (EWMA from σ 0.55) and the keeper');
  const common = {
    KISS_PROGRAM_ID: d.programId.toBase58(),
    USDC_MINT: mint.toBase58(),
    SOLANA_RPC_URL: RPC,
    PRICE_RPC_URL: RPC,
    MAKER_PRICE_SOURCE: 'push-feed',
    PYTH_API_KEY: '',
  };
  for (const [i, m] of MAKERS.entries()) {
    start(`maker-${m.name}`, process.execPath, ['apps/maker/src/main.ts'], {
      ...common,
      MAKER_NAME: m.name,
      MAKER_PORT: String(m.port),
      MAKER_KEYPAIR: writeKeypair(dir, `maker-${m.name}`, makerKeys[i] as Keypair),
      MAKER_VOL_MODE: m.mode,
      MAKER_VOL_SOL: m.sigma,
      MAKER_MIN_DISTANCE_BPS: '5',
      MAKER_ALLOWED_ORIGINS: 'http://localhost:3000',
    });
  }
  start('keeper', process.execPath, ['apps/keeper/src/main.ts'], {
    ...common,
    KEEPER_PORT: String(KEEPER_PORT),
    KEEPER_KEYPAIR: writeKeypair(dir, 'keeper', keeper),
    KEEPER_POLL_MS: '1000',
    KEEPER_PUSH_POLL_MS: '500',
  });
  for (const m of MAKERS) {
    await waitFor(
      `maker ${m.name} health`,
      async () => {
        const res = await fetch(`http://127.0.0.1:${m.port}/health`);
        return res.ok ? true : undefined;
      },
      30_000,
    );
  }
  await waitFor(
    'keeper health',
    async () => ((await fetch(`http://127.0.0.1:${KEEPER_PORT}/health`)).ok ? true : undefined),
    30_000,
  );
  check(true, 'both makers and the keeper report healthy');

  // A quote race, as the web app runs it: ask every maker, verify each signed message, take the cheapest.
  const race = async (request: QuoteRequest): Promise<VerifiedQuote & { ok: true }> => {
    const now = await fetchChainTime(connection);
    const answers = await Promise.all(
      MAKERS.map(async (m) => {
        const res = await fetch(`http://127.0.0.1:${m.port}/quote`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(request),
        });
        if (!res.ok) throw new Error(`maker ${m.name}: HTTP ${res.status} ${await res.text()}`);
        return verifyQuote((await res.json()) as QuoteResponse, request, d, now);
      }),
    );
    const good = answers.filter((a): a is VerifiedQuote & { ok: true } => a.ok);
    check(
      good.length === 2,
      `both makers returned quotes that verify (${answers.map((a) => (a.ok ? 'ok' : a.reason)).join(', ')})`,
    );
    const [a, b] = good as [VerifiedQuote & { ok: true }, VerifiedQuote & { ok: true }];
    console.log(`    A premium ${usd(a.quote.premium)}, B premium ${usd(b.quote.premium)}`);
    return a.quote.premium <= b.quote.premium ? a : b;
  };
  const fill = async (q: VerifiedQuote & { ok: true }) =>
    send(
      connection,
      buyer,
      fillInstructions({
        deployment: d,
        buyer: buyer.publicKey,
        message: q.message,
        signature: q.signature,
      }),
    );

  step('Cover 1: a 10-minute Down cover 0.15% below spot, from the cheaper maker');
  const now = await fetchChainTime(connection);
  const request1: QuoteRequest = {
    buyer: buyer.publicKey.toBase58(),
    feedId: FEEDS['SOL/USD'],
    direction: 'down',
    barrier: '19970000000',
    expo: -8,
    windowEnd: now + 600,
    payout: (10n * USDC).toString(),
  };
  const best1 = await race(request1);
  check(
    best1.quote.maker.equals(makerB.publicKey),
    'maker B (lower σ) is cheaper and wins the race',
  );
  const before = await tokenBalance(connection, buyerUsdc);
  const freeB = (await fetchMaker(connection, d.programId, makerB.publicKey))?.free ?? 0n;
  signatures.fill = await fill(best1);
  const cover1 = coverPda(d.programId, best1.quote.maker, best1.quote.nonce);
  const c1 = await fetchCover(connection, d.programId, cover1);
  check(c1?.status === 'armed', `cover ${cover1.toBase58()} armed`);
  check(
    (await tokenBalance(connection, buyerUsdc)) === before - best1.quote.premium,
    'buyer paid exactly the signed premium',
  );
  check(
    (await fetchMaker(connection, d.programId, makerB.publicKey))?.free ===
      freeB - (best1.quote.payout - best1.quote.premium),
    'maker B locked payout − premium',
  );
  await assertSolvent(connection, d, 'after fill 1');

  step('Cover 2: a far trigger over the shortest window, from maker A, to expire');
  const request2: QuoteRequest = {
    ...request1,
    barrier: '15000000000',
    windowEnd: (await fetchChainTime(connection)) + 3 + 65,
    payout: (5n * USDC).toString(),
  };
  const answer = await fetch(`http://127.0.0.1:${MAKERS[0].port}/quote`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request2),
  });
  const q2 = await verifyQuote(
    (await answer.json()) as QuoteResponse,
    request2,
    d,
    await fetchChainTime(connection),
  );
  if (!q2.ok) throw new Error(`maker A quote: ${q2.reason}`);
  await fill(q2);
  const cover2 = coverPda(d.programId, makerA.publicKey, q2.quote.nonce);
  check(
    (await fetchCover(connection, d.programId, cover2))?.status === 'armed',
    `cover ${cover2.toBase58()} armed`,
  );
  await assertSolvent(connection, d, 'after fill 2');

  step('A touch: SOL prints $199.50; the keeper proves it with the push-feed update');
  await waitFor(
    'the window to open',
    async () => ((await fetchChainTime(connection)) > (c1?.windowStart ?? 0) ? true : undefined),
    20_000,
  );
  const buyerBefore = await tokenBalance(connection, buyerUsdc);
  spot = 19_950_000_000n;
  await pump();
  const tripped = await waitFor(
    'the keeper to prove cover 1',
    async () => {
      const c = await fetchCover(connection, d.programId, cover1);
      return c?.status === 'tripped' ? c : undefined;
    },
    30_000,
  );
  spot = 20_000_000_000n;
  check(
    tripped.tripPrice === 19_950_000_000n,
    `tripped at the proven price ($${Number(tripped.tripPrice) / 1e8})`,
  );
  check(
    tripped.tripPublishTime >= tripped.windowStart && tripped.tripPublishTime <= tripped.windowEnd,
    'proof published inside the window',
  );
  check(
    (await tokenBalance(connection, buyerUsdc)) === buyerBefore + tripped.payout,
    `buyer received the ${usd(tripped.payout)} payout`,
  );
  signatures.prove = await keeperReported('lastProof');
  await assertSolvent(connection, d, 'after the touch');

  step('An expiry: jump past cover 2’s window and grace; the keeper settles it');
  const c2 = await fetchCover(connection, d.programId, cover2);
  const freeA = (await fetchMaker(connection, d.programId, makerA.publicKey))?.free ?? 0n;
  await cheat('surfnet_timeTravel', [
    { absoluteTimestamp: ((c2?.windowEnd ?? 0) + (c2?.graceSecs ?? 0) + 10) * 1000 },
  ]);
  await pump();
  const expired = await waitFor(
    'the keeper to settle cover 2',
    async () => {
      const c = await fetchCover(connection, d.programId, cover2);
      return c?.status === 'expired' ? c : undefined;
    },
    30_000,
  );
  check(
    (await fetchMaker(connection, d.programId, makerA.publicKey))?.free === freeA + expired.payout,
    'maker A credited the whole payout',
  );
  signatures.settle = await keeperReported('lastSettle');
  await assertSolvent(connection, d, 'after the expiry');

  clearInterval(pumping);
  if (process.env.KISS_E2E_LOGS) console.log(`\n--- keeper log ---\n${logTail('keeper', 40)}`);
  console.log('\nE2E green. Signatures (local validator):');
  for (const [k, v] of Object.entries(signatures)) console.log(`  ${k.padEnd(10)} ${v}`);
  console.log(`  buyer ATA  ${associatedTokenAddress(buyer.publicKey, mint).toBase58()}`);
}

/** The keeper confirms after the chain changes, so its report can lag the account by a moment. */
function keeperReported(field: 'lastProof' | 'lastSettle'): Promise<string> {
  return waitFor(
    `the keeper's ${field}`,
    async () => {
      const health = (await (
        await fetch(`http://127.0.0.1:${KEEPER_PORT}/health`)
      ).json()) as Record<string, { signature?: string } | null>;
      return health[field]?.signature;
    },
    10_000,
  );
}

async function assertSolvent(connection: Connection, d: Deployment, when: string) {
  const s = await solvency(connection, d);
  check(
    s.exact,
    `I1 ${when}: vault ${usd(s.vault)} = free ${usd(s.free)} + escrow ${usd(s.escrow)}`,
  );
}

try {
  await main();
} catch (e) {
  failed = true;
  console.error(`\n✗ ${(e as Error).message}`);
  for (const name of ['maker-A', 'maker-B', 'keeper', 'surfpool'])
    console.error(`\n--- ${name} log ---\n${logTail(name)}`);
} finally {
  for (const child of children) child.kill('SIGTERM');
  rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}
