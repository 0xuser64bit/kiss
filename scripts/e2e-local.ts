// pnpm e2e:local: the whole system on a local Surfpool validator, with no external accounts.
//
// Deploys the real program, runs maker A, maker B and the keeper as separate processes from
// their production entry points, and drives a buyer through a quote race, a fill, a touch the
// keeper proves, and an expiry the keeper settles. After every step it checks solvency (I1) to
// the unit from chain reads.
//
// The one synthetic input is the price: a local validator has no Pyth publishers, so the run
// writes the SOL/USD, ETH/USD and BTC/USD push-feed accounts itself (`surfnet_setAccount`), in
// exactly the layout the Pyth receiver writes. Makers price from them and the keeper proves with
// them.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  associatedTokenAddress,
  type CoverTransaction,
  closeCoverIx,
  coverFromTransactions,
  coverPda,
  type Deployment,
  FEEDS,
  fetchChainTime,
  fetchConfig,
  fetchCover,
  fetchMaker,
  fillInstructions,
  type QuoteRequest,
  type QuoteResponse,
  type VerifiedQuote,
  verifyQuote,
} from '@kiss/sdk';
import { type Connection, Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { askMakers, fund, send, solvency, tokenBalance, usd, waitFor } from './lib.ts';
import { type Stack, startStack, USDC } from './local-stack.ts';
import { deposit, setPaused, withdraw } from './ops.ts';

const MAKER_PORTS: [number, number] = [18_787, 18_788];
const KEEPER_PORT = 18_790;
const signatures: Record<string, string> = {};
const dir = mkdtempSync(join(tmpdir(), 'kiss-e2e-'));
let stack: Stack | undefined;
let failed = false;

function step(message: string) {
  console.log(`\n▸ ${message}`);
}

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(`check failed: ${message}`);
  console.log(`  ✓ ${message}`);
}

async function assertSolvent(connection: Connection, d: Deployment, when: string) {
  const s = await solvency(connection, d);
  check(
    s.exact,
    `I1 ${when}: vault ${usd(s.vault)} = free ${usd(s.free)} + escrow ${usd(s.escrow)}`,
  );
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

async function main() {
  const s = await startStack(
    {
      dir,
      rpcPort: 18_899,
      makerPorts: MAKER_PORTS,
      keeperPort: KEEPER_PORT,
      graceSecs: 60,
      makerMinDistanceBps: 5,
      pushPollMs: 500,
      keeperPollMs: 1_000,
    },
    step,
  );
  stack = s;
  const { connection, deployment: d } = s;
  const [makerA, makerB] = s.makers;

  check(
    (await fetchConfig(connection, d.programId))?.graceSecs === 60,
    'Config written by initialize',
  );
  check(
    (await fetchMaker(connection, d.programId, makerA.publicKey))?.free === 500n * USDC,
    'maker A free 500',
  );
  await assertSolvent(connection, d, 'after deposits');
  await withdraw(connection, d, makerA, 1n * USDC);
  check(
    (await fetchMaker(connection, d.programId, makerA.publicKey))?.free === 499n * USDC,
    'maker A withdrew 1 USDC (pnpm ops withdraw)',
  );
  await deposit(connection, d, makerA, 1n * USDC);
  await assertSolvent(connection, d, 'after a withdrawal and a deposit');

  const buyer = Keypair.generate();
  await connection.confirmTransaction(
    await connection.requestAirdrop(buyer.publicKey, 10 * LAMPORTS_PER_SOL),
  );
  const buyerUsdc = await fund(
    connection,
    s.admin,
    d.usdcMint,
    s.mintAuthority,
    buyer.publicKey,
    100n * USDC,
  );

  // The price pump: every second, every feed at its current price, published "now".
  let sol = 20_000_000_000n; // $200.00, expo −8
  const pump = () => s.setPrices({ sol, btc: 8_500_000_000_000n });
  const pumping = setInterval(() => void pump().catch(() => {}), 1_000);

  // A quote race, as the web app runs it: ask every maker, verify each signed message, take the cheapest.
  const race = async (request: QuoteRequest): Promise<VerifiedQuote & { ok: true }> => {
    const answers = await askMakers(
      MAKER_PORTS.map((port) => `http://127.0.0.1:${port}`),
      request,
      d,
      await fetchChainTime(connection),
    );
    const good = answers.filter((a): a is { url: string } & VerifiedQuote & { ok: true } => a.ok);
    check(
      good.length === 2,
      `both makers returned quotes that verify (${answers.map((a) => (a.ok ? 'ok' : a.reason)).join(', ')})`,
    );
    console.log(`    premiums ${good.map((g) => usd(g.quote.premium)).join(' < ')}`);
    return good[0] as VerifiedQuote & { ok: true };
  };
  const fill = (q: VerifiedQuote & { ok: true }) =>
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
  const request1: QuoteRequest = {
    buyer: buyer.publicKey.toBase58(),
    feedId: FEEDS['SOL/USD'],
    direction: 'down',
    barrier: '19970000000',
    expo: -8,
    windowEnd: (await fetchChainTime(connection)) + 600,
    payout: (10n * USDC).toString(),
  };
  const best1 = await race(request1);
  check(
    best1.quote.maker.equals(makerB.publicKey),
    'maker B (lower σ) is cheaper and wins the race',
  );
  // The admin's one lever: a pause stops this fill, and a resume lets the same signed quote through.
  await setPaused(connection, d.programId, s.admin, true);
  const refused = await fill(best1).then(
    () => 'filled',
    (e: Error) => e.message,
  );
  check(/0x1770\b|"Custom":6000/.test(refused), 'paused (pnpm ops pause): the fill is refused');
  await setPaused(connection, d.programId, s.admin, false);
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
  const answer = await fetch(`http://127.0.0.1:${MAKER_PORTS[0]}/quote`, {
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
  sol = 19_950_000_000n;
  await pump();
  const tripped = await waitFor(
    'the keeper to prove cover 1',
    async () => {
      const c = await fetchCover(connection, d.programId, cover1);
      return c?.status === 'tripped' ? c : undefined;
    },
    30_000,
  );
  sol = 20_000_000_000n;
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
  await s.cheat('surfnet_timeTravel', [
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

  step('The buyer closes cover 2 and takes its rent back (ADR 0017); its history still tells it');
  const rent = (await connection.getAccountInfo(cover2))?.lamports ?? 0;
  const lamports = await connection.getBalance(buyer.publicKey, 'confirmed');
  signatures.close = await send(connection, buyer, [
    closeCoverIx(d.programId, cover2, buyer.publicKey),
  ]);
  const fee =
    (
      await connection.getTransaction(signatures.close, {
        maxSupportedTransactionVersion: 0,
        commitment: 'confirmed',
      })
    )?.meta?.fee ?? 0;
  check(rent > 0 && !(await connection.getAccountInfo(cover2)), 'cover 2 is closed');
  check(
    (await connection.getBalance(buyer.publicKey, 'confirmed')) === lamports + rent - fee,
    `the buyer got the ${rent / LAMPORTS_PER_SOL} SOL rent back (less the ${fee}-lamport fee)`,
  );
  const txs: CoverTransaction[] = [];
  for (const { signature } of await connection.getSignaturesForAddress(cover2)) {
    const tx = await connection.getTransaction(signature, {
      maxSupportedTransactionVersion: 0,
      commitment: 'confirmed',
    });
    if (!tx?.meta?.logMessages) continue;
    const keys = tx.transaction.message.getAccountKeys();
    txs.push({
      signature,
      logs: tx.meta.logMessages,
      instructions: tx.transaction.message.compiledInstructions.map((ix) => ({
        programId: keys.get(ix.programIdIndex),
        accounts: ix.accountKeyIndexes.map((i) => keys.get(i)),
        data: ix.data,
      })),
    });
  }
  const rebuilt = coverFromTransactions(cover2, txs)?.cover;
  check(
    rebuilt !== undefined &&
      rebuilt.status === 'expired' &&
      rebuilt.windowStart === expired.windowStart &&
      rebuilt.windowEnd === expired.windowEnd &&
      rebuilt.barrier === expired.barrier &&
      rebuilt.payout === expired.payout &&
      rebuilt.premium === expired.premium &&
      rebuilt.buyer.equals(expired.buyer) &&
      rebuilt.maker.equals(expired.maker),
    'the closed cover rebuilds from its transactions, terms and outcome exact',
  );
  await assertSolvent(connection, d, 'after the close');

  clearInterval(pumping);
  console.log('\nE2E green. Signatures (local validator):');
  for (const [k, v] of Object.entries(signatures)) console.log(`  ${k.padEnd(10)} ${v}`);
  console.log(`  buyer ATA  ${associatedTokenAddress(buyer.publicKey, d.usdcMint).toBase58()}`);
}

try {
  await main();
} catch (e) {
  failed = true;
  console.error(`\n✗ ${(e as Error).message}`);
  if (stack)
    for (const name of ['maker-A', 'maker-B', 'keeper'])
      console.error(`\n--- ${name} log ---\n${stack.log(name)}`);
} finally {
  stack?.stop();
  rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}
