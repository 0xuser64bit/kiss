// Runs the keeper (PROTOCOL.md §9): pnpm dev:keeper
import { createServer } from 'node:http';
import { BENCHMARKS_URL, FEEDS } from '@kiss/sdk';
import { env, envNumber, logger, readKeypair } from '@kiss/sdk/node';
import { Connection, PublicKey } from '@solana/web3.js';
import { startKeeper } from './keeper.ts';

// RPC URLs can hold a provider's key, and error messages quote them.
const log = logger('keeper', [
  process.env.SOLANA_RPC_URL,
  process.env.PRICE_RPC_URL,
  process.env.MAINNET_RPC_URL,
  process.env.PYTH_API_KEY,
]);
// A library can leave a rejected promise unhandled (web3.js's confirmTransaction does on one RPC
// error, and the Pyth receiver's sendAll uses it), and Node would exit. The keeper holds nothing it
// doesn't rebuild from chain on its next cycle (ADR 0010), so it logs and keeps proving.
process.on('unhandledRejection', (e) =>
  log.error('unhandled_rejection', { message: (e as Error)?.message ?? String(e) }),
);
const apiKey = process.env.PYTH_API_KEY?.trim();
const keeper = startKeeper({
  connection: new Connection(env('SOLANA_RPC_URL', 'https://api.devnet.solana.com'), 'confirmed'),
  deployment: {
    programId: new PublicKey(env('KISS_PROGRAM_ID')),
    usdcMint: new PublicKey(env('USDC_MINT')),
  },
  keypair: readKeypair(env('KEEPER_KEYPAIR', '.keys/keeper.json')),
  feeds: Object.values(FEEDS),
  pollMs: envNumber('KEEPER_POLL_MS', 5_000, 500, 600_000),
  pushPollMs: envNumber('KEEPER_PUSH_POLL_MS', 10_000, 250, 60_000),
  batch: envNumber('KEEPER_BATCH', 4, 1, 4),
  priorityMicroLamports: envNumber('KEEPER_PRIORITY_MICROLAMPORTS', 10_000, 0, 10_000_000),
  hermes: apiKey
    ? { baseUrl: env('PYTH_HERMES_URL', 'https://pyth.dourolabs.app/hermes'), apiKey }
    : undefined,
  benchmarks: apiKey ? { baseUrl: env('PYTH_BENCHMARKS_URL', BENCHMARKS_URL), apiKey } : undefined,
  log,
});

const port = envNumber('KEEPER_PORT', 8790, 1, 65_535);
const server = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    const h = keeper.health();
    res.writeHead(h.ok ? 200 : 503, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    });
    res.end(JSON.stringify(h));
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not_found"}');
});
server.listen(port, () =>
  log.info('listening', {
    port,
    keeper: keeper.health().keeper,
    priceSource: keeper.health().priceSource,
  }),
);
const stop = () => {
  keeper.stop();
  server.close(() => process.exit(0));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
