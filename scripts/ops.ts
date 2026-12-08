// pnpm ops <command>: operate a Kiss deployment. The admin can only pause and tune new covers; a
// maker only moves its own free balance (ADR 0012, PROTOCOL.md §4.1–4.4).
//
//   status                             Config, vault, makers, armed covers and the I1 check; with
//                                      MAKER_URLS, KEEPER_URL and FAUCET_KEYPAIR set, the services'
//                                      health and the faucet's float (the daily keep-alive check)
//   init --max-payout <USDC>           initialize, as the program's upgrade authority
//        [--max-conf-bps 50] [--start-delay 3] [--grace 600]
//   deposit <USDC> | withdraw <USDC>   the maker moves its free balance
//   pause | resume                     the admin stops or restarts new fills; nothing else changes
//   create-mint                        a test USDC (tUSDC) mint, 6 decimals, FAUCET_KEYPAIR its authority
//   mint <USDC> --to <wallet>          mint tUSDC into a wallet's token account (makers, a test buyer)
//   arm [--market SOL] [--bps 10]      buy short covers from the makers (MAKER_URLS) as E2E_BUYER_KEYPAIR:
//       [--minutes 10] [--payout 5]    a Down --bps under spot and an Up --bps over it, each from
//       [--side down,up]               the cheaper maker, so a touch can be watched live
//
// Reads SOLANA_RPC_URL, KISS_PROGRAM_ID and USDC_MINT; the admin signs with DEPLOYER_KEYPAIR (who
// also pays for the test-mint commands), a maker with MAKER_KEYPAIR. Anything that sends a
// transaction to a cluster other than a local validator needs --yes: without it, the command prints
// what it would do and stops.
import { parseArgs } from 'node:util';
import {
  associatedTokenAddress,
  coverPda,
  DEVNET_CONFIG,
  type Deployment,
  type Direction,
  decodeMint,
  FEEDS,
  type FeedSymbol,
  fetchChainTime,
  fetchConfig,
  fetchMaker,
  fillInstructions,
  formatFixedPoint,
  formatUsdc,
  type InitializeArgs,
  initializeIx,
  KISS_PROGRAM_ID,
  makerDepositIx,
  makerWithdrawIx,
  parseUsdc,
  readPushFeeds,
  TOKEN_PROGRAM_ID,
  toFixedPoint,
  USDC_DECIMALS,
  updateConfigIx,
} from '@kiss/sdk';
import { env, envList, readKeypair } from '@kiss/sdk/node';
import { Connection, type Keypair, PublicKey } from '@solana/web3.js';
import { askMakers, createMint, fund, send, solvency } from './lib.ts';

/** Checks the mint `initialize` would fix forever: classic SPL Token, six decimals (ADR 0014). */
export async function checkMint(connection: Connection, mint: PublicKey): Promise<void> {
  const info = await connection.getAccountInfo(mint);
  if (!info) throw new Error(`no account at the USDC mint ${mint.toBase58()}`);
  if (!info.owner.equals(TOKEN_PROGRAM_ID)) {
    throw new Error(`${mint.toBase58()} is not a classic SPL Token mint (ADR 0014)`);
  }
  const { decimals } = decodeMint(info.data);
  if (decimals !== USDC_DECIMALS) {
    throw new Error(`${mint.toBase58()} has ${decimals} decimals; Kiss needs ${USDC_DECIMALS}`);
  }
}

export async function initialize(
  connection: Connection,
  d: Deployment,
  admin: Keypair,
  args: InitializeArgs,
): Promise<string> {
  if (await fetchConfig(connection, d.programId)) throw new Error('Kiss is already initialized');
  await checkMint(connection, d.usdcMint);
  return send(connection, admin, [initializeIx(d, admin.publicKey, args)]);
}

/** Deposits into the maker's free balance from its USDC associated token account. */
export function deposit(connection: Connection, d: Deployment, maker: Keypair, units: bigint) {
  const from = associatedTokenAddress(maker.publicKey, d.usdcMint);
  return send(connection, maker, [makerDepositIx(d, maker.publicKey, from, units)]);
}

/** Withdraws from the maker's free balance to its USDC associated token account. */
export async function withdraw(
  connection: Connection,
  d: Deployment,
  maker: Keypair,
  units: bigint,
) {
  const account = await fetchMaker(connection, d.programId, maker.publicKey);
  if (!account || account.free < units) {
    throw new Error(`the free balance is ${formatUsdc(account?.free ?? 0n)} USDC`);
  }
  const to = associatedTokenAddress(maker.publicKey, d.usdcMint);
  return send(connection, maker, [makerWithdrawIx(d, maker.publicKey, to, units)]);
}

/** Pauses or resumes new fills. Proofs, settlement and withdrawals never pause. */
export function setPaused(
  connection: Connection,
  programId: PublicKey,
  admin: Keypair,
  paused: boolean,
) {
  return send(connection, admin, [updateConfigIx(programId, admin.publicKey, { paused })]);
}

export async function status(connection: Connection, d: Deployment) {
  const config = await fetchConfig(connection, d.programId);
  if (!config) return { initialized: false as const };
  if (!config.usdcMint.equals(d.usdcMint)) {
    throw new Error(
      `USDC_MINT is ${d.usdcMint.toBase58()}, the Config's is ${config.usdcMint.toBase58()}`,
    );
  }
  return { initialized: true as const, config, ...(await solvency(connection, d)) };
}

/**
 * Buys a cover per side from the cheapest maker: the trigger `bps` from the live Pyth spot,
 * a `seconds` window, `payout` USDC. Returns what each side got, or why no maker offered.
 */
export async function arm(
  connection: Connection,
  d: Deployment,
  buyer: Keypair,
  makers: readonly string[],
  o: { feed: FeedSymbol; bps: number; seconds: number; payout: bigint; sides: Direction[] },
): Promise<
  Array<{ side: Direction; trigger: string; cover?: PublicKey; fill?: string; offers: string }>
> {
  const spotFeeds = new Connection(
    process.env.PRICE_RPC_URL?.trim() ||
      process.env.MAINNET_RPC_URL?.trim() ||
      'https://api.mainnet-beta.solana.com',
    'confirmed',
  );
  const out = [];
  for (const side of o.sides) {
    const tick = (await readPushFeeds(spotFeeds, [FEEDS[o.feed]])).get(FEEDS[o.feed]);
    if (!tick) throw new Error(`no ${o.feed} price`);
    const spot = Number(tick.price) * 10 ** tick.expo;
    const level = spot * (side === 'down' ? 1 - o.bps / 10_000 : 1 + o.bps / 10_000);
    // Cents, rounded away from spot so the distance is never less than asked.
    const trigger = (
      (side === 'down' ? Math.floor(level * 100) : Math.ceil(level * 100)) / 100
    ).toFixed(2);
    const now = await fetchChainTime(connection);
    const request = {
      buyer: buyer.publicKey.toBase58(),
      feedId: FEEDS[o.feed],
      direction: side,
      barrier: toFixedPoint(trigger, tick.expo).toString(),
      expo: tick.expo,
      windowEnd: now + o.seconds,
      payout: o.payout.toString(),
    };
    const answers = await askMakers(makers, request, d, now);
    const offers = answers
      .map((a) => `${a.url}: ${a.ok ? `${formatFixedPoint(a.quote.premium, -6)} USDC` : a.reason}`)
      .join(' · ');
    const best = answers.find((a) => a.ok);
    if (!best?.ok) {
      out.push({ side, trigger, offers });
      continue;
    }
    const fill = await send(
      connection,
      buyer,
      fillInstructions({
        deployment: d,
        buyer: buyer.publicKey,
        message: best.message,
        signature: best.signature,
      }),
    );
    out.push({
      side,
      trigger,
      cover: coverPda(d.programId, best.quote.maker, best.quote.nonce),
      fill,
      offers,
    });
  }
  return out;
}

export const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const MAINNET_GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';

/**
 * The cluster a connection actually reaches, judged by its genesis hash, not its URL host. A wrong
 * RPC URL that points at mainnet (a copied .env, a hijacked provider) must not let `--yes` send a
 * real transaction to the wrong chain (SECURITY.md, wrong-cluster operator guards). Returns null
 * when the hash is unavailable, so the caller can fail closed rather than guess.
 */
export async function clusterKind(
  connection: Connection,
): Promise<'devnet' | 'mainnet' | 'local' | null> {
  try {
    const genesis = await connection.getGenesisHash();
    if (genesis === DEVNET_GENESIS) return 'devnet';
    if (genesis === MAINNET_GENESIS) return 'mainnet';
    return 'local';
  } catch {
    return null;
  }
}

/** A service's /health body, with `ok` false if it can't be reached. */
async function health(url: string): Promise<Record<string, unknown>> {
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/health`, {
      signal: AbortSignal.timeout(5_000),
    });
    return { ...((await res.json()) as Record<string, unknown>), ok: res.ok };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      yes: { type: 'boolean', default: false },
      'max-payout': { type: 'string' },
      'max-conf-bps': { type: 'string' },
      'start-delay': { type: 'string' },
      grace: { type: 'string' },
      to: { type: 'string' },
      market: { type: 'string', default: 'SOL' },
      bps: { type: 'string', default: '10' },
      minutes: { type: 'string', default: '10' },
      payout: { type: 'string', default: '5' },
      side: { type: 'string', default: 'down,up' },
    },
  });
  const [command, amount] = positionals;
  const rpc = env('SOLANA_RPC_URL', 'https://api.devnet.solana.com');
  const connection = new Connection(rpc, 'confirmed');
  const d: Deployment = {
    programId: new PublicKey(env('KISS_PROGRAM_ID', KISS_PROGRAM_ID.toBase58())),
    // Read when used: create-mint runs before there is a USDC_MINT.
    get usdcMint() {
      return new PublicKey(env('USDC_MINT'));
    },
  };
  const cluster = `${new URL(rpc).host} (program ${d.programId.toBase58()})`;
  // Confirm by the cluster's real identity (genesis hash), never by the URL host: a .env that points
  // at mainnet must not be confirmed by a hostname that merely looks local.
  let kind: Awaited<ReturnType<typeof clusterKind>> = null;
  const confirm = async (what: string) => {
    kind ??= await clusterKind(connection);
    if (kind === null)
      console.log(`Could not read the genesis hash of ${rpc}; refusing to send. Check the RPC.`);
    if (kind === 'local') return true;
    // A named non-local cluster: devnet or mainnet or unknown, always needs an explicit --yes.
    if (values.yes && kind !== null) {
      if (kind === 'mainnet')
        console.log('  (genesis is MAINNET: this sends a real transaction to mainnet)');
      return true;
    }
    console.log(`Would ${what} on ${cluster}. Run again with --yes to send it.`);
    return false;
  };
  const whole = (name: string, fallback: number) => {
    const raw = values[name as keyof typeof values];
    const n = raw === undefined ? fallback : Number(raw);
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`--${name} must be a whole number`);
    return n;
  };

  switch (command) {
    case 'status': {
      const s = await status(connection, d);
      if (!s.initialized) {
        console.log(`Kiss is not initialized on ${cluster}.`);
        return;
      }
      const c = s.config;
      console.log(`Kiss on ${cluster}`);
      console.log(`  admin        ${c.admin.toBase58()}`);
      console.log(`  USDC mint    ${c.usdcMint.toBase58()}`);
      console.log(`  fills        ${c.paused ? 'PAUSED' : 'open'}`);
      console.log(`  max payout   ${formatUsdc(c.maxPayout)} USDC`);
      console.log(
        `  conf limit   ${c.maxConfBps} bps · start delay ${c.startDelaySecs} s · grace ${c.graceSecs} s`,
      );
      console.log(
        `  I1           vault ${formatUsdc(s.vault)} ${s.exact ? '=' : s.solvent ? '>' : '<'} free ${formatUsdc(s.free)} + escrow ${formatUsdc(s.escrow)}`,
      );
      if (!s.solvent) {
        console.log(
          '  SHORTFALL: re-run to rule out a transaction between reads; if it stays, pause.',
        );
        process.exitCode = 1;
      }
      // The daily health check (docs/OPERATIONS.md): the running services, and the faucet's float.
      for (const url of envList('MAKER_URLS')) {
        const h = await health(url);
        console.log(
          `  maker        ${url} ${h.ok ? 'ok' : 'DOWN'} · ${h.name ? `${h.name} · ` : ''}free ${h.free ?? '?'} · price ${typeof h.priceAgeMs === 'number' ? `${(h.priceAgeMs / 1000).toFixed(1)} s` : '?'} old`,
        );
        if (!h.ok) process.exitCode = 1;
      }
      const keeperUrl = process.env.KEEPER_URL?.trim();
      if (keeperUrl) {
        const h = await health(keeperUrl);
        const last = h.lastProof as { at?: string } | null | undefined;
        const sweep = h.sweep as { backlogSecs?: number } | null | undefined;
        const backlog =
          typeof sweep?.backlogSecs === 'number' ? ` · sweep backlog ${sweep.backlogSecs}s` : '';
        console.log(
          `  keeper       ${keeperUrl} ${h.ok ? 'ok' : 'DOWN'} · watching ${h.watched ?? '?'} · fees ${h.feeBalanceSol ?? '?'} SOL · last proof ${last?.at ?? 'none'}${backlog}`,
        );
        if (!h.ok) process.exitCode = 1;
        // An hour of unchecked seconds means the sweep isn't keeping up: a restart, a dropped
        // stream or proofs that keep failing. Still provable until grace, but worth a look.
        if (typeof sweep?.backlogSecs === 'number' && sweep.backlogSecs > 3_600) {
          console.log('  SWEEP BACKLOG: over an hour of unchecked seconds; check the keeper logs.');
          process.exitCode = 1;
        }
      }
      const faucet = process.env.FAUCET_KEYPAIR?.trim();
      if (faucet) {
        const sol = (await connection.getBalance(readKeypair(faucet).publicKey)) / 1e9;
        console.log(`  faucet       ${sol} SOL float${sol < 0.2 ? ' · LOW: top it up' : ''}`);
      }
      return;
    }
    case 'init': {
      if (!values['max-payout']) throw new Error('init needs --max-payout <USDC>');
      const args: InitializeArgs = {
        maxPayout: parseUsdc(values['max-payout']),
        maxConfBps: whole('max-conf-bps', DEVNET_CONFIG.maxConfBps),
        startDelaySecs: whole('start-delay', DEVNET_CONFIG.startDelaySecs),
        graceSecs: whole('grace', DEVNET_CONFIG.graceSecs),
      };
      const admin = readKeypair(env('DEPLOYER_KEYPAIR', '~/.config/solana/id.json'));
      const what = `initialize with USDC mint ${d.usdcMint.toBase58()} (fixed forever), max payout ${formatUsdc(args.maxPayout)} USDC, conf ${args.maxConfBps} bps, start delay ${args.startDelaySecs} s, grace ${args.graceSecs} s, admin ${admin.publicKey.toBase58()}`;
      if (!(await confirm(what))) return;
      console.log(`initialized: ${await initialize(connection, d, admin, args)}`);
      return;
    }
    case 'deposit':
    case 'withdraw': {
      if (!amount) throw new Error(`${command} needs an amount in USDC`);
      const units = parseUsdc(amount);
      if (units <= 0n) throw new Error('the amount must be positive');
      const maker = readKeypair(env('MAKER_KEYPAIR'));
      if (
        !(await confirm(
          `${command} ${formatUsdc(units)} USDC for maker ${maker.publicKey.toBase58()}`,
        ))
      )
        return;
      const signature = await (command === 'deposit' ? deposit : withdraw)(
        connection,
        d,
        maker,
        units,
      );
      const free = (await fetchMaker(connection, d.programId, maker.publicKey))?.free ?? 0n;
      console.log(
        `${command === 'deposit' ? 'deposited' : 'withdrew'}: ${signature} · free ${formatUsdc(free)} USDC`,
      );
      return;
    }
    case 'create-mint': {
      const payer = readKeypair(env('DEPLOYER_KEYPAIR', '~/.config/solana/id.json'));
      const authority = readKeypair(env('FAUCET_KEYPAIR')).publicKey;
      if (
        !(await confirm(`create a 6-decimal test USDC mint with authority ${authority.toBase58()}`))
      )
        return;
      const mint = await createMint(connection, payer, authority);
      console.log(`tUSDC mint: ${mint.toBase58()} (set USDC_MINT and NEXT_PUBLIC_USDC_MINT to it)`);
      return;
    }
    case 'mint': {
      if (!amount || !values.to) throw new Error('mint needs an amount in USDC and --to <wallet>');
      const units = parseUsdc(amount);
      const to = new PublicKey(values.to);
      const payer = readKeypair(env('DEPLOYER_KEYPAIR', '~/.config/solana/id.json'));
      const authority = readKeypair(env('FAUCET_KEYPAIR'));
      if (!(await confirm(`mint ${formatUsdc(units)} tUSDC to ${to.toBase58()}`))) return;
      const ata = await fund(connection, payer, d.usdcMint, authority, to, units);
      console.log(`minted ${formatUsdc(units)} tUSDC to ${ata.toBase58()}`);
      return;
    }
    case 'pause':
    case 'resume': {
      const admin = readKeypair(env('DEPLOYER_KEYPAIR', '~/.config/solana/id.json'));
      if (!(await confirm(`${command} new fills`))) return;
      console.log(
        `${command}d: ${await setPaused(connection, d.programId, admin, command === 'pause')}`,
      );
      return;
    }
    case 'arm': {
      const feed = `${values.market.toUpperCase()}/USD` as FeedSymbol;
      if (!(feed in FEEDS)) throw new Error(`--market must be one of SOL, ETH, BTC`);
      const sides = values.side.split(',').map((x) => x.trim()) as Direction[];
      if (!sides.every((x) => x === 'down' || x === 'up'))
        throw new Error('--side is down, up or both');
      const bps = Number(values.bps);
      const minutes = Number(values.minutes);
      if (!(bps > 0 && bps < 5_000)) throw new Error('--bps must be between 0 and 5000');
      if (!(minutes >= 2 && minutes <= 10_080)) throw new Error('--minutes must be 2 to 10080');
      const payout = parseUsdc(values.payout);
      const buyer = readKeypair(env('E2E_BUYER_KEYPAIR', '.keys/e2e-buyer.json'));
      const makers = envList('MAKER_URLS', 'http://127.0.0.1:8787,http://127.0.0.1:8788');
      if (
        !(await confirm(
          `buy ${sides.join(' and ')} ${feed} covers ${bps} bps from spot, ${minutes} minutes, ${formatUsdc(payout)} USDC payout, as ${buyer.publicKey.toBase58()}`,
        ))
      )
        return;
      for (const r of await arm(connection, d, buyer, makers, {
        feed,
        bps,
        seconds: Math.round(minutes * 60),
        payout,
        sides,
      })) {
        console.log(`${r.side} at $${r.trigger}: ${r.offers}`);
        console.log(r.cover ? `  armed ${r.cover.toBase58()} · fill ${r.fill}` : '  not bought');
      }
      return;
    }
    default:
      console.error(
        'usage: pnpm ops status | init --max-payout <USDC> [--max-conf-bps n] [--start-delay s] [--grace s]\n' +
          '                  | deposit <USDC> | withdraw <USDC> | pause | resume\n' +
          '                  | create-mint | mint <USDC> --to <wallet>\n' +
          '                  | arm [--market SOL] [--bps 10] [--minutes 10] [--payout 5] [--side down,up]   [--yes]',
      );
      process.exitCode = 2;
  }
}

if (import.meta.main) {
  main().catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
