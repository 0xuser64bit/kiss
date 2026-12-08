// Runs one maker (PROTOCOL.md §8). Run twice, as A (fixed σ) and B (EWMA σ):
//   pnpm dev:maker                       # A on :8787
//   MAKER_NAME=B MAKER_PORT=8788 MAKER_VOL_MODE=ewma MAKER_KEYPAIR=.keys/maker-b.json pnpm dev:maker
import { checkPolicy, ewmaTracker, termSigma } from '@kiss/pricing';
import {
  CLOCK_SYSVAR,
  configPda,
  decodeClock,
  decodeConfig,
  decodeMaker,
  FEEDS,
  makerPda,
  type PriceTick,
} from '@kiss/sdk';
import { ed25519Signer, env, envList, envNumber, logger, readKeypair } from '@kiss/sdk/node';
import { Connection, PublicKey } from '@solana/web3.js';
import { createPriceSource } from './price-source.ts';
import { createMakerServer } from './server.ts';

// RPC URLs can hold a provider's key, and error messages quote them.
const log = logger('maker', [
  process.env.SOLANA_RPC_URL,
  process.env.PRICE_RPC_URL,
  process.env.MAINNET_RPC_URL,
  process.env.PYTH_API_KEY,
]);
const name = env('MAKER_NAME', 'A');
const keypair = readKeypair(env('MAKER_KEYPAIR', '.keys/maker-a.json'));
const deployment = {
  programId: new PublicKey(env('KISS_PROGRAM_ID')),
  usdcMint: new PublicKey(env('USDC_MINT')),
};
const volMode = env('MAKER_VOL_MODE', 'fixed');
if (volMode !== 'fixed' && volMode !== 'ewma')
  throw new Error('MAKER_VOL_MODE must be fixed or ewma');
const fixedSigma: Record<string, number> = {
  [FEEDS['SOL/USD']]: envNumber('MAKER_VOL_SOL', 0.65, 0.05, 5),
  [FEEDS['ETH/USD']]: envNumber('MAKER_VOL_ETH', 0.6, 0.05, 5),
  [FEEDS['BTC/USD']]: envNumber('MAKER_VOL_BTC', 0.45, 0.05, 5),
};
const feeds = Object.keys(fixedSigma);
const policy = {
  markupBps: envNumber('MAKER_MARKUP_BPS', 1_500, 0, 100_000),
  floorBps: envNumber('MAKER_FLOOR_BPS', 20, 1, 10_000),
  maxProb: envNumber('MAKER_MAX_PROB', 0.95, 0.01, 0.99),
  minDistanceBps: envNumber('MAKER_MIN_DISTANCE_BPS', 50, 0, 10_000),
  maxConfBps: envNumber('MAKER_MAX_CONF_BPS', 50, 1, 1_000),
  maxPayout: BigInt(envNumber('MAKER_MAX_PAYOUT_USDC', 100, 1, 1_000_000)) * 1_000_000n,
  maxPriceAgeSecs: envNumber('MAKER_MAX_PRICE_AGE_SECS', 10, 1, 120),
  // Read from the on-chain Config below; quoting waits for that read (free stays unknown until then).
  startDelaySecs: 60,
};
checkPolicy(policy);

// Prices: Hermes as the primary when there is an API key, with the keyless mainnet push feeds
// always running beside it as the fallback (PROTOCOL.md §8): the newer tick per feed wins, so a
// dead or refused stream degrades prices to the push feed's age (a few seconds for SOL/USD and
// BTC/USD, ~255 s for ETH/USD, RESEARCH.md §1) instead of stopping quotes.
const ewma = new Map(feeds.map((id) => [id, ewmaTracker(fixedSigma[id] ?? 0.65)]));
const apiKey = process.env.PYTH_API_KEY?.trim();
const sourceSetting = env('MAKER_PRICE_SOURCE', 'auto');
const useHermes = sourceSetting === 'hermes' || (sourceSetting === 'auto' && Boolean(apiKey));
if (sourceSetting === 'hermes' && !apiKey)
  throw new Error('MAKER_PRICE_SOURCE=hermes needs PYTH_API_KEY');
const priceRpc = new Connection(
  env('PRICE_RPC_URL', env('MAINNET_RPC_URL', 'https://api.mainnet-beta.solana.com')),
  'confirmed',
);
const pushPollMs = envNumber('MAKER_PRICE_POLL_MS', 5_000, 250, 60_000);
const priceSource = createPriceSource({
  feeds,
  hermes: useHermes
    ? { baseUrl: env('PYTH_HERMES_URL', 'https://pyth.dourolabs.app/hermes'), apiKey: apiKey ?? '' }
    : undefined,
  push: { connection: priceRpc, pollMs: pushPollMs },
  // Maker B: the EWMA now, reverting to its fixed σ over the cover's horizon (PRICING.md §5).
  observe: (tick: PriceTick) =>
    ewma.get(tick.feedId)?.onPrice(Number(tick.price) * 10 ** tick.expo, tick.publishTime),
  log,
});
void priceSource.pollPush();
setInterval(() => void priceSource.pollPush(), pushPollMs).unref();

// The maker's free balance, for /health and the capital check; the Config's start delay, which the
// window and clock-lag checks use; and the cluster clock's offset from this machine's, which quotes
// expire and windows open by (PROTOCOL.md §6.2). One read for all three.
const cluster = new Connection(env('SOLANA_RPC_URL', 'https://api.devnet.solana.com'), 'confirmed');
// How long a chain read stays usable. The refresh runs every 5 s; 30 s tolerates a few failed
// polls, then the maker fails closed rather than quote against a stale free balance or clock
// (SECURITY.md, maker chain-cache freshness; PROTOCOL.md §8).
const CHAIN_MAX_AGE_MS = envNumber('MAKER_CHAIN_MAX_AGE_SECS', 30, 5, 600) * 1_000;
let free: bigint | undefined;
let clockOffset = 0;
let lastChainReadAt = 0;
const chainStale = () => free === undefined || Date.now() - lastChainReadAt > CHAIN_MAX_AGE_MS;
const refreshChain = async () => {
  try {
    const [config, maker, clock] = await cluster.getMultipleAccountsInfo([
      configPda(deployment.programId),
      makerPda(deployment.programId, keypair.publicKey),
      CLOCK_SYSVAR,
    ]);
    if (!config?.owner.equals(deployment.programId)) {
      throw new Error('no Kiss Config on this cluster: is the program initialized?');
    }
    if (!clock) throw new Error('no Clock sysvar');
    policy.startDelaySecs = decodeConfig(config.data).startDelaySecs;
    free = maker?.owner.equals(deployment.programId) ? decodeMaker(maker.data).free : 0n;
    clockOffset = decodeClock(clock.data) - Math.floor(Date.now() / 1000);
    lastChainReadAt = Date.now();
  } catch (e) {
    log.warn('chain_read', { message: (e as Error).message });
  }
};
void refreshChain();
setInterval(refreshChain, 5_000).unref();

const server = createMakerServer({
  name,
  signer: ed25519Signer(keypair),
  deployment,
  policy,
  ttlSecs: envNumber('MAKER_QUOTE_TTL_SECS', 10, 2, 60),
  price: (id) => priceSource.price(id),
  sigma: (id, t) => {
    const long = fixedSigma[id];
    const now = ewma.get(id)?.sigma();
    if (long === undefined) return undefined;
    return volMode === 'ewma' && now !== undefined ? termSigma(now, long, t) : long;
  },
  free: () => free,
  chainStale,
  priceSource: useHermes ? 'hermes' : 'push-feed',
  ...(useHermes ? { hermesAgeMs: () => priceSource.hermesAgeMs() ?? null } : {}),
  feeds,
  allowedOrigins: envList('MAKER_ALLOWED_ORIGINS', 'http://localhost:3000'),
  rateLimit: { burst: 10, perSecond: 1 },
  trustProxy: env('MAKER_TRUST_PROXY', 'false') === 'true',
  log,
  chainNow: () => Math.floor(Date.now() / 1000) + clockOffset,
});
const port = envNumber('MAKER_PORT', 8787, 1, 65_535);
server.listen(port, () =>
  log.info('listening', {
    name,
    port,
    maker: keypair.publicKey.toBase58(),
    volMode,
    priceSource: useHermes ? 'hermes' : 'push-feed',
  }),
);
const stop = () => {
  priceSource.stop();
  server.close(() => process.exit(0));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
