// "Prove it yourself" (PROTOCOL.md §9):
//   node apps/keeper/src/cli.ts prove --cover <address> --at <unix> [--dry-run]
//     fetches the first signed Hermes update at or after --at (needs PYTH_API_KEY), checks it
//     against the cover with prove_touch's rules, then posts and proves it.
//   node apps/keeper/src/cli.ts prove --cover <address> --scan [--dry-run]
//     searches the window so far, a minute per Benchmarks request (needs PYTH_API_KEY), and
//     proves with the first signed update that trips the cover: no need to know when it touched.
//   node apps/keeper/src/cli.ts prove --cover <address> --push-feed [--dry-run]
//     tries the cluster's current push-feed account instead (keyless).
//   node apps/keeper/src/cli.ts show --cover <address>
//   node apps/keeper/src/cli.ts post (--at <unix> | --latest) [--feed SOL/USD]
//     posts a signed Hermes update through the receiver, reads the account back (owner,
//     verification level, publish time), then closes it; prints cost and latency.
import { parseArgs } from 'node:util';
import {
  BENCHMARKS_URL,
  benchmarksRange,
  decodePriceUpdate,
  FEEDS,
  type FeedSymbol,
  fetchChainTime,
  fetchCover,
  formatFixedPoint,
  hermesAt,
  hermesLatest,
  KISS_RECEIVER_FLAVOUR,
  PYTH_RECEIVER,
  proofDeadline,
  provesTouch,
  pushFeedAddress,
  readPushFeeds,
} from '@kiss/sdk';
import { env, envNumber, readKeypair } from '@kiss/sdk/node';
import { Connection, PublicKey } from '@solana/web3.js';
import { proofInstructions, send } from './chain.ts';
import { postAndProve, receiverFor, sendInOrder } from './pyth-post.ts';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    cover: { type: 'string' },
    at: { type: 'string' },
    latest: { type: 'boolean', default: false },
    feed: { type: 'string', default: 'SOL/USD' },
    'push-feed': { type: 'boolean', default: false },
    scan: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
});
const [command] = positionals;
const covered = (command === 'prove' || command === 'show') && values.cover;
const posting = command === 'post' && (values.latest || values.at);
if (!covered && !posting) {
  console.error(
    'usage: cli.ts prove --cover <address> (--at <unix> | --scan | --push-feed) [--dry-run]\n' +
      '       cli.ts show --cover <address>\n' +
      '       cli.ts post (--at <unix> | --latest) [--feed SOL/USD]',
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
const priority = envNumber('KEEPER_PRIORITY_MICROLAMPORTS', 10_000, 0, 10_000_000);

if (command === 'post') {
  const feed = FEEDS[values.feed as FeedSymbol];
  if (!feed) throw new Error(`--feed must be one of ${Object.keys(FEEDS).join(', ')}`);
  const hermes = {
    baseUrl: env('PYTH_HERMES_URL', 'https://pyth.dourolabs.app/hermes'),
    apiKey: env('PYTH_API_KEY'),
  };
  const keypair = readKeypair(env('KEEPER_KEYPAIR', '.keys/keeper.json'));
  const receiver = receiverFor(connection, keypair);
  const started = Date.now();
  const update = values.at
    ? await hermesAt(hermes, [feed], Number(values.at))
    : await hermesLatest(hermes, [feed]);
  const fetched = Date.now();
  const before = await connection.getBalance(keypair.publicKey);
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: false });
  await builder.addPostPriceUpdates(update.data);
  const account = builder.getPriceUpdateAccount(feed);
  const posts = await sendInOrder(
    connection,
    keypair,
    await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: priority }),
  );
  const posted = Date.now();
  const info = await connection.getAccountInfo(account, 'confirmed');
  if (!info) throw new Error(`nothing at ${account.toBase58()} after the post`);
  const u = decodePriceUpdate(info.data);
  const held = await connection.getBalance(keypair.publicKey);
  // Reclaim the rent: the price-update account, and the encoded VAA the post left open.
  const cleanup = receiver.newTransactionBuilder({ closeUpdateAccounts: false });
  await cleanup.addClosePreviousEncodedVaasInstructions();
  await cleanup.addPriceConsumerInstructions(async () => [
    await receiver.buildClosePriceUpdateInstruction(account),
  ]);
  const closes = await sendInOrder(
    connection,
    keypair,
    await cleanup.buildVersionedTransactions({ computeUnitPriceMicroLamports: priority }),
  );
  const after = await connection.getBalance(keypair.publicKey);
  console.log(
    JSON.stringify(
      {
        feed: values.feed,
        asked: values.at ? new Date(Number(values.at) * 1000).toISOString() : 'latest',
        account: account.toBase58(),
        receiver: info.owner.equals(PYTH_RECEIVER[KISS_RECEIVER_FLAVOUR])
          ? `${KISS_RECEIVER_FLAVOUR} (${info.owner.toBase58()})`
          : `OTHER: ${info.owner.toBase58()}`,
        verification: u.verification.level,
        price: formatFixedPoint(u.price, u.expo),
        conf: formatFixedPoint(u.conf, u.expo),
        publishTime: new Date(u.publishTime * 1000).toISOString(),
        ageWhenPostedSecs: Math.round(posted / 1000 - u.publishTime),
        postTransactions: posts,
        closeTransactions: closes,
        latencyMs: { hermes: fetched - started, postAndConfirm: posted - fetched },
        lamports: { lockedWhilePosted: before - held, netCost: before - after },
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const address = new PublicKey(values.cover as string);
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

if (values.scan) {
  const benchmarks = {
    baseUrl: env('PYTH_BENCHMARKS_URL', BENCHMARKS_URL),
    apiKey: env('PYTH_API_KEY'),
  };
  // Seconds under 5 s old may not be in Benchmarks yet; the keeper's stream has those.
  const end = Math.min(cover.windowEnd, (await fetchChainTime(connection)) - 5);
  for (let from = cover.windowStart; from <= end; from += 60) {
    const seconds = Math.min(60, end - from + 1);
    const updates = await benchmarksRange(benchmarks, [cover.feedId], from, seconds);
    const hit = updates.find((u) =>
      u.ticks.some(
        (t) =>
          t.feedId === cover.feedId &&
          provesTouch({ ...t, verification: { level: 'full' } }, cover),
      ),
    );
    const tick = hit?.ticks.find((t) => t.feedId === cover.feedId);
    process.stderr.write(
      `\rchecked ${new Date((from + seconds - 1) * 1000).toISOString()} (${from + seconds - cover.windowStart} s of the window)`,
    );
    if (hit && tick) {
      console.log(
        `\nBenchmarks: ${price(tick.price)} ± ${price(tick.conf)} at ${new Date(tick.publishTime * 1000).toISOString()} proves the cover`,
      );
      if (values['dry-run']) process.exit(0);
      const signatures = await postAndProve(
        receiverFor(connection, keypair),
        connection,
        deployment,
        keypair,
        hit.data,
        cover.feedId,
        watched,
        priority,
      );
      console.log(`posted and proved: ${signatures.join(' ')}`);
      process.exit(0);
    }
    // Pyth allows 10 requests per 10 s per IP.
    await new Promise((r) => setTimeout(r, 1_100));
  }
  console.log('\nno signed Pyth update in the window so far proves this cover');
  process.exit(1);
}

if (!values.at) throw new Error('--at <unix seconds>, --scan or --push-feed is required');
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
