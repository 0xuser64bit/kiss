// pnpm dev:local: a whole Kiss deployment on this machine, for the web app and for rehearsals.
//
// Surfpool with the program deployed and initialized (grace 60 s), makers A and B, the keeper, and
// the Pyth SOL/USD, ETH/USD and BTC/USD prices written into the local push feeds every 2 seconds:
// - KISS_LOCAL_PRICE=mirror (default): the real prices, read keylessly from the mainnet push feeds;
// - KISS_LOCAL_PRICE=walk: a synthetic random walk (σ from KISS_LOCAL_SIGMA, default 0.6) from the
//   last real price, for touching nearby triggers quickly. Synthetic: never present it as market data.
//
// It writes apps/web/.env.local for a localnet build; then run `pnpm dev:web` and open
// http://localhost:3000. The web app offers a local keypair wallet on localnet, and its test faucet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEEDS, readPushFeeds } from '@kiss/sdk';
import { Connection } from '@solana/web3.js';
import { DEFAULT_PRICES, type Prices, ROOT, startStack, toExpo8 } from './local-stack.ts';

const MODE = process.env.KISS_LOCAL_PRICE === 'walk' ? 'walk' : 'mirror';
const SIGMA = Number(process.env.KISS_LOCAL_SIGMA ?? 0.6);
const MAINNET = process.env.MAINNET_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com';
const dir = join(ROOT, 'target/local');
mkdirSync(dir, { recursive: true });

const stack = await startStack(
  {
    dir,
    rpcPort: 8_899,
    makerPorts: [8_787, 8_788],
    keeperPort: 8_790,
    graceSecs: 60,
    makerMinDistanceBps: 5,
    pushPollMs: 1_000,
    keeperPollMs: 2_000,
  },
  (m) => console.log(`▸ ${m}`),
);

const mainnet = new Connection(MAINNET, 'confirmed');
let prices: Prices = { ...DEFAULT_PRICES };
let live = false;
const readMainnet = async () => {
  const ticks = await readPushFeeds(mainnet, Object.values(FEEDS));
  const sol = ticks.get(FEEDS['SOL/USD']);
  const eth = ticks.get(FEEDS['ETH/USD']);
  const btc = ticks.get(FEEDS['BTC/USD']);
  if (sol && eth && btc) {
    prices = { sol: toExpo8(sol), eth: toExpo8(eth), btc: toExpo8(btc) };
    live = true;
  }
};
await readMainnet().catch((e) =>
  console.warn(
    `mainnet prices unavailable (${(e as Error).message}); starting from $200 / $2,600 / $85,000`,
  ),
);

const stepSigma = SIGMA * Math.sqrt(2 / 31_536_000);
const walk = (p: bigint) => {
  // A standard normal draw by Box-Muller; p·exp(σ√Δt·z − σ²Δt/2) keeps the walk a martingale.
  const z = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  return BigInt(Math.round(Number(p) * Math.exp(stepSigma * z - (stepSigma * stepSigma) / 2)));
};
setInterval(async () => {
  try {
    if (MODE === 'mirror') await readMainnet();
    else
      prices = {
        sol: walk(prices.sol),
        eth: walk(prices.eth ?? DEFAULT_PRICES.eth),
        btc: walk(prices.btc),
      };
    await stack.setPrices(prices);
  } catch (e) {
    console.warn(`price update failed: ${(e as Error).message}`);
  }
}, 2_000);
await stack.setPrices(prices);

const env = [
  '# Written by pnpm dev:local. Localnet only; delete it to point the web app back at devnet.',
  'NEXT_PUBLIC_SOLANA_CLUSTER=localnet',
  `NEXT_PUBLIC_SOLANA_RPC_URL=${stack.rpc}`,
  `NEXT_PUBLIC_KISS_PROGRAM_ID=${stack.deployment.programId.toBase58()}`,
  `NEXT_PUBLIC_USDC_MINT=${stack.deployment.usdcMint.toBase58()}`,
  'NEXT_PUBLIC_MAKER_URLS=http://127.0.0.1:8787,http://127.0.0.1:8788',
  `PRICE_RPC_URL=${stack.rpc}`,
  `MAINNET_RPC_URL=${MAINNET}`,
  `FAUCET_KEYPAIR=${stack.mintAuthorityPath}`,
  'FAUCET_USDC=1000',
  'FAUCET_SOL=2',
  '',
].join('\n');
writeFileSync(join(ROOT, 'apps/web/.env.local'), env);

console.log(`
Kiss is running locally.
  validator  ${stack.rpc}
  program    ${stack.deployment.programId.toBase58()}
  tUSDC      ${stack.deployment.usdcMint.toBase58()}
  makers     http://127.0.0.1:8787 (A)  http://127.0.0.1:8788 (B)
  keeper     http://127.0.0.1:8790/health
  prices     ${MODE === 'walk' ? `synthetic random walk, σ ${SIGMA}` : live ? 'mirrored from the mainnet push feeds' : 'fixed (mainnet unreachable)'}
  logs       target/local/*.log

apps/web/.env.local is written: run \`pnpm dev:web\` and open http://localhost:3000.
Ctrl-C stops everything.`);

const stop = () => {
  stack.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
