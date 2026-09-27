// "Prove it yourself" (PROTOCOL.md §9):
//   node apps/keeper/src/cli.ts prove --cover <address> --at <unix> [--dry-run]
//     fetches the first signed Hermes update at or after --at (needs PYTH_API_KEY), checks it
//     against the cover with prove_touch's rules, then posts and proves it.
//   node apps/keeper/src/cli.ts prove --cover <address> --push-feed [--dry-run]
//     tries the cluster's current push-feed account instead (keyless).
//   node apps/keeper/src/cli.ts show --cover <address>
import { parseArgs } from 'node:util';
import {
  fetchCover,
  formatFixedPoint,
  hermesAt,
  proofDeadline,
  provesTouch,
  pushFeedAddress,
  readPushFeeds,
} from '@kiss/sdk';
import { env, readKeypair } from '@kiss/sdk/node';
import { Connection, PublicKey } from '@solana/web3.js';
import { proofInstructions, send } from './chain.ts';
import { postAndProve, receiverFor } from './pyth-post.ts';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    cover: { type: 'string' },
    at: { type: 'string' },
    'push-feed': { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
});
const [command] = positionals;
if ((command !== 'prove' && command !== 'show') || !values.cover) {
  console.error(
    'usage: cli.ts prove --cover <address> (--at <unix> | --push-feed) [--dry-run]\n       cli.ts show --cover <address>',
  );
  process.exit(2);
}

const connection = new Connection(
  env('SOLANA_RPC_URL', 'https://api.devnet.solana.com'),
  'confirmed',
);
const deployment = {
  programId: new PublicKey(env('KISS_PROGRAM_ID')),
  usdcMint: new PublicKey(env('USDC_MINT')),
};
const address = new PublicKey(values.cover);
const cover = await fetchCover(connection, deployment.programId, address);
if (!cover) {
  console.error(`no Kiss cover at ${address.toBase58()}`);
  process.exit(1);
}
const price = (v: bigint) => formatFixedPoint(v, cover.expo);
console.log(
  JSON.stringify(
    {
      cover: address.toBase58(),
      status: cover.status,
      direction: cover.direction,
      trigger: price(cover.barrier),
      window: [
        new Date(cover.windowStart * 1000).toISOString(),
        new Date(cover.windowEnd * 1000).toISOString(),
      ],
      proofDeadline: new Date(proofDeadline(cover) * 1000).toISOString(),
      payout: formatFixedPoint(cover.payout, -6),
      ...(cover.status === 'tripped'
        ? {
            tripPrice: price(cover.tripPrice),
            tripPublishTime: new Date(cover.tripPublishTime * 1000).toISOString(),
          }
        : {}),
    },
    null,
    2,
  ),
);
if (command === 'show') process.exit(0);
if (cover.status !== 'armed') {
  console.error(`the cover is ${cover.status}; there is nothing to prove`);
  process.exit(1);
}

const keypair = readKeypair(env('KEEPER_KEYPAIR', '.keys/keeper.json'));
const priority = Number(process.env.KEEPER_PRIORITY_MICROLAMPORTS ?? 10_000);
const watched = [{ address, cover }];

if (values['push-feed']) {
  const tick = (await readPushFeeds(connection, [cover.feedId])).get(cover.feedId);
  if (!tick) throw new Error('no push-feed update for this feed on this cluster');
  const proves = provesTouch({ ...tick, verification: { level: 'full' } }, cover);
  console.log(
    `push feed: ${price(tick.price)} at ${new Date(tick.publishTime * 1000).toISOString()}: ${proves ? 'proves' : 'does not prove'} the cover`,
  );
  if (!proves || values['dry-run']) process.exit(proves ? 0 : 1);
  const ixs = await proofInstructions(
    connection,
    deployment,
    keypair.publicKey,
    pushFeedAddress(cover.feedId),
    watched,
  );
  console.log(`proved: ${await send(connection, keypair, ixs, priority)}`);
  process.exit(0);
}

if (!values.at) throw new Error('--at <unix seconds> or --push-feed is required');
const apiKey = env('PYTH_API_KEY');
const update = await hermesAt(
  { baseUrl: env('PYTH_HERMES_URL', 'https://pyth.dourolabs.app/hermes'), apiKey },
  [cover.feedId],
  Number(values.at),
);
const tick = update.ticks.find((t) => t.feedId === cover.feedId);
if (!tick) throw new Error('Hermes returned no update for this feed');
const proves = provesTouch({ ...tick, verification: { level: 'full' } }, cover);
console.log(
  `Hermes: ${price(tick.price)} ± ${price(tick.conf)} at ${new Date(tick.publishTime * 1000).toISOString()}: ${proves ? 'proves' : 'does not prove'} the cover`,
);
if (!proves || values['dry-run']) process.exit(proves ? 0 : 1);
const signatures = await postAndProve(
  receiverFor(connection, keypair),
  connection,
  deployment,
  keypair,
  update.data,
  cover.feedId,
  watched,
  priority,
);
console.log(`posted and proved: ${signatures.join(' ')}`);
