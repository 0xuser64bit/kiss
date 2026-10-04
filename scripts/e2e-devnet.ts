// pnpm e2e:devnet: the whole system on a live cluster, with real Pyth prices and nothing forced.
//
// Against the deployment in the environment (SOLANA_RPC_URL, KISS_PROGRAM_ID, USDC_MINT), its
// running makers (MAKER_URLS) and keeper (KEEPER_URL), a funded buyer (E2E_BUYER_KEYPAIR) buys, from
// the cheaper maker each time:
// - an expiring cover: a far trigger over the shortest window, which the keeper must settle;
// - a touch pair: Down 0.1% under spot and Up 0.1% over it, 10 minutes each, which the keeper must
//   prove if a Pyth price on the cluster reaches either.
// After every step it checks solvency (I1) from chain reads, then waits for the outcomes. Anyone can
// send USDC to the vault, so a live cluster promises vault ≥ free + escrow; the run reports whether
// it was exact.
//
// A touch is up to the market. On devnet the keeper sees the sponsored push feed, which moves about
// every five minutes (with PYTH_API_KEY, every Hermes tick), so a quiet market ends a run with no
// touch: the run then says so and exits 2, never 0.
import {
  associatedTokenAddress,
  type CoverAccount,
  coverPda,
  type Deployment,
  FEEDS,
  fetchChainTime,
  fetchConfig,
  fetchCover,
  fetchCovers,
  fetchMaker,
  fillInstructions,
  formatFixedPoint,
  type QuoteRequest,
  readPushFeeds,
  type VerifiedQuote,
} from '@kiss/sdk';
import { env, envList, readKeypair } from '@kiss/sdk/node';
import { Connection, PublicKey } from '@solana/web3.js';
import { askMakers, retry, send, solvency, tokenBalance, usd, waitFor } from './lib.ts';

const connection = new Connection(
  env('SOLANA_RPC_URL', 'https://api.devnet.solana.com'),
  'confirmed',
);
const d: Deployment = {
  programId: new PublicKey(env('KISS_PROGRAM_ID')),
  usdcMint: new PublicKey(env('USDC_MINT')),
};
const makers = envList('MAKER_URLS', 'http://127.0.0.1:8787,http://127.0.0.1:8788');
const keeperUrl = env('KEEPER_URL', 'http://127.0.0.1:8790');
const buyer = readKeypair(env('E2E_BUYER_KEYPAIR', '.keys/e2e-buyer.json'));
const USDC = 1_000_000n;
/** Where fills take the premium from and proofs pay out. */
const ata = associatedTokenAddress(buyer.publicKey, d.usdcMint);
const signatures: Array<[string, string]> = [];

const check = (ok: boolean, message: string) => {
  if (!ok) throw new Error(`check failed: ${message}`);
  console.log(`  ✓ ${message}`);
};

async function assertSolvent(when: string) {
  const s = await retry(() => solvency(connection, d));
  check(
    s.solvent,
    `I1 ${when}: vault ${usd(s.vault)} ${s.exact ? '=' : '≥'} free ${usd(s.free)} + escrow ${usd(s.escrow)}`,
  );
}

type Won = { url: string } & VerifiedQuote & { ok: true };

/** Races the makers for `request`, fills the cheapest offer, and checks the fill to the unit. */
async function buy(label: string, request: QuoteRequest): Promise<PublicKey> {
  const answers = await askMakers(makers, request, d, await fetchChainTime(connection));
  const best = answers.find((a): a is Won => a.ok);
  console.log(
    `    ${answers.map((a) => `${a.url}: ${a.ok ? usd(a.quote.premium) : a.reason}`).join(' · ')}`,
  );
  if (!best) throw new Error(`${label}: no maker offered`);
  const { quote } = best;
  const [paid, free] = [
    await retry(() => tokenBalance(connection, ata)),
    (await fetchMaker(connection, d.programId, quote.maker))?.free ?? 0n,
  ];
  const signature = await send(
    connection,
    buyer,
    fillInstructions({
      deployment: d,
      buyer: buyer.publicKey,
      message: best.message,
      signature: best.signature,
      buyerUsdc: ata,
    }),
  );
  signatures.push([`fill ${label}`, signature]);
  const address = coverPda(d.programId, quote.maker, quote.nonce);
  const cover = await fetchCover(connection, d.programId, address);
  check(cover?.status === 'armed', `${label}: cover ${address.toBase58()} armed (${best.url})`);
  check(
    (await retry(() => tokenBalance(connection, ata))) === paid - quote.premium,
    `${label}: the buyer paid exactly the signed premium, ${usd(quote.premium)}`,
  );
  // Another buyer can fill against the same maker meanwhile, so the maker's side is a bound.
  const after = (await fetchMaker(connection, d.programId, quote.maker))?.free ?? 0n;
  check(
    after <= free - (quote.payout - quote.premium),
    `${label}: the maker locked payout − premium, ${usd(quote.payout - quote.premium)}`,
  );
  return address;
}

async function health(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5_000) });
  const body = (await res.json()) as Record<string, unknown>;
  if (!res.ok || body.ok !== true) throw new Error(`${url}/health: ${JSON.stringify(body)}`);
  return body;
}

const settled = (address: PublicKey, deadline: number) =>
  waitFor<CoverAccount>(
    `cover ${address.toBase58()} to settle`,
    async () => {
      const c = await fetchCover(connection, d.programId, address);
      return c && c.status !== 'armed' ? c : undefined;
    },
    Math.max(0, deadline - Date.now()),
    5_000,
  );

async function main() {
  console.log('▸ Preflight');
  const config = await fetchConfig(connection, d.programId);
  check(Boolean(config) && Boolean(config?.usdcMint.equals(d.usdcMint)), 'Config found, same mint');
  check(config?.paused === false, 'fills are open');
  for (const url of makers) check(Boolean(await health(url)), `maker ${url} healthy`);
  const keeper = await health(keeperUrl);
  check(true, `keeper ${keeperUrl} healthy (prices from ${String(keeper.priceSource)})`);
  const sol = await connection.getBalance(buyer.publicKey);
  check(sol >= 20_000_000, `buyer ${buyer.publicKey.toBase58()} holds ${sol / 1e9} SOL`);
  await assertSolvent('before');

  const now = await fetchChainTime(connection);
  // Triggers are set from spot read just before each quote: the pair sits 0.1% away, and a quote
  // asked a few seconds late can find it too close, or crossed.
  const mainnet = new Connection(env('MAINNET_RPC_URL', 'https://api.mainnet-beta.solana.com'));
  const at = async (bps: bigint) => {
    const tick = (await readPushFeeds(mainnet, [FEEDS['SOL/USD']])).get(FEEDS['SOL/USD']);
    if (!tick || tick.expo !== -8) throw new Error('no SOL/USD price');
    console.log(`    SOL/USD spot ${formatFixedPoint(tick.price, -8)} (mainnet push feed)`);
    return ((tick.price * (10_000n + bps)) / 10_000n).toString();
  };
  const base = {
    buyer: buyer.publicKey.toBase58(),
    feedId: FEEDS['SOL/USD'],
    expo: -8,
  } as const;

  console.log('\n▸ An expiring cover: 20% under spot, the shortest window');
  const delay = config?.startDelaySecs ?? 3;
  const expiring = await buy('expiring', {
    ...base,
    direction: 'down',
    barrier: await at(-2_000n),
    windowEnd: now + delay + 75,
    payout: (2n * USDC).toString(),
  });
  await assertSolvent('after the expiring fill');

  console.log('\n▸ A touch pair: 0.1% either side of spot, 10 minutes each');
  const windowEnd = (await fetchChainTime(connection)) + 600;
  const down = await buy('down', {
    ...base,
    direction: 'down',
    barrier: await at(-10n),
    windowEnd,
    payout: (5n * USDC).toString(),
  });
  const up = await buy('up', {
    ...base,
    direction: 'up',
    barrier: await at(10n),
    windowEnd,
    payout: (5n * USDC).toString(),
  });
  await assertSolvent('after the pair');

  console.log('\n▸ Outcomes: the keeper proves touches and settles expiries (up to ~12 minutes)');
  const grace = config?.graceSecs ?? 600;
  const e = await fetchCover(connection, d.programId, expiring);
  const expiry =
    Date.now() + ((e?.windowEnd ?? 0) + grace + 90 - (await fetchChainTime(connection))) * 1000;
  // The pair is watched until its window closes; a touch is proven within seconds of its print.
  const pairDeadline = Date.now() + (windowEnd + 30 - (await fetchChainTime(connection))) * 1000;
  // Every armed cover of this buyer, earlier runs' leftovers included: any of them can trip and pay
  // while this run waits.
  const armedBefore = await retry(() =>
    fetchCovers(connection, d.programId, { buyer: buyer.publicKey, status: 'armed' }),
  );
  const before = await retry(() => tokenBalance(connection, ata));
  const pair = await Promise.all(
    [down, up].map((address) => settled(address, pairDeadline).catch(() => undefined)),
  );
  const tripped = pair.filter((c): c is CoverAccount => c?.status === 'tripped');
  for (const c of tripped) {
    check(
      c.tripPublishTime >= c.windowStart && c.tripPublishTime <= c.windowEnd,
      `${c.direction} tripped at $${formatFixedPoint(c.tripPrice, -8)}, published inside the window`,
    );
  }
  // The balance and the tripped set must describe one moment: read the set on both sides of the
  // balance, and trust the pair only if nothing tripped in between.
  const trippedSince = async () =>
    (
      await retry(() =>
        fetchCovers(connection, d.programId, { buyer: buyer.publicKey, status: 'tripped' }),
      )
    ).filter((t) => armedBefore.some((a) => a.address.equals(t.address)));
  let after = 0n;
  let nowTripped = await trippedSince();
  for (let i = 0; ; i++) {
    after = await retry(() => tokenBalance(connection, ata));
    const again = await trippedSince();
    if (again.length === nowTripped.length) break;
    if (i === 2) throw new Error('covers kept tripping while the balance was read');
    nowTripped = again;
  }
  const paidOut = nowTripped.reduce((sum, t) => sum + t.cover.payout, 0n);
  check(
    after === before + paidOut,
    `the buyer received exactly the payouts of the ${nowTripped.length} cover(s) that tripped, ${usd(paidOut)}`,
  );
  await assertSolvent('after the pair');
  const x = await settled(expiring, expiry);
  check(x.status === 'expired', 'the expiring cover expired, settled by the keeper');
  await assertSolvent('after the expiry');

  console.log('\nSignatures (devnet):');
  for (const [k, v] of signatures) console.log(`  ${k.padEnd(14)} ${v}`);
  for (const [name, c] of [
    ['down', down],
    ['up', up],
  ] as const)
    console.log(`  cover ${name.padEnd(8)} ${c.toBase58()}`);
  console.log(`  expiring       ${expiring.toBase58()}`);
  if (tripped.length === 0) {
    console.log(
      '\nNo touch this run: no Pyth print on the cluster reached ±0.1% inside the window.',
    );
    process.exitCode = 2;
    return;
  }
  console.log(
    `\nE2E green on a live cluster: ${tripped.length} real touch(es) proven and paid, an expiry settled.`,
  );
}

main().catch((e: Error) => {
  console.error(`\n✗ ${e.message}`);
  process.exitCode = 1;
});
