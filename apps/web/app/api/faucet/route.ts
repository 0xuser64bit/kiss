// GET /api/faucet: what the test faucet grants, or 404 when it is off.
// POST /api/faucet {wallet}: tops the wallet up with the deployment's test USDC and a little SOL.
// Devnet and local validators only; see src/server/faucet.ts.
import {
  associatedTokenAddress,
  confirmSignature,
  createAssociatedTokenAccountIdempotentIx,
  decodeMint,
  decodeTokenAccount,
  formatUsdc,
  mintToIx,
} from '@kiss/sdk';
import { readKeypair } from '@kiss/sdk/node';
import { Connection, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { DEPLOYMENT, PUBLIC_RPC_URL } from '@/lib/config';
import { logUpstreamError, SOLANA_RPC_URL, WEB_TRUST_PROXY } from '@/server/env';
import { DEVNET_GENESIS, faucetConfig, topUp } from '@/server/faucet';
import { throttle } from '@/server/throttle';

// A grant waits for its devnet transaction to confirm, a few seconds as a rule: room for a slow RPC
// within any host's limit for a function.
export const maxDuration = 30;

let config: ReturnType<typeof faucetConfig>;
try {
  config = faucetConfig(process.env);
} catch (e) {
  // A bad FAUCET_SOL turns the faucet off instead of killing the route at import.
  console.error('faucet misconfigured', e);
  config = undefined;
}
const connection = new Connection(SOLANA_RPC_URL ?? PUBLIC_RPC_URL, 'confirmed');
// Per client (behind a trusted proxy): two grants in ten minutes. Across everyone: a burst of five,
// then one every 30 s. A spray of fresh wallets from many addresses gets at most 120 grants an hour;
// the float (FAUCET_SOL each, plus a token account's rent) is the ceiling on what it can take.
const limits = throttle({
  perClient: { burst: 2, perSecond: 1 / 600 },
  global: { burst: 5, perSecond: 1 / 30 },
  maxInFlight: 2,
  trustProxy: WEB_TRUST_PROXY,
});

let isTestCluster: Promise<boolean> | undefined;
/** A validator on this machine, or devnet by its genesis hash: never mainnet, whatever the env says. */
function testCluster(): Promise<boolean> {
  let host: string;
  try {
    host = new URL(SOLANA_RPC_URL ?? PUBLIC_RPC_URL).hostname;
  } catch {
    return Promise.resolve(false);
  }
  if (host === '127.0.0.1' || host === 'localhost') return Promise.resolve(true);
  isTestCluster ??= connection
    .getGenesisHash()
    .then((hash) => hash === DEVNET_GENESIS)
    .catch(() => {
      isTestCluster = undefined;
      return false;
    });
  return isTestCluster;
}

const off = () => new Response(null, { status: 404 });
const sol = (lamports: bigint) => (Number(lamports) / 1e9).toString();

export async function GET() {
  if (!config) return off();
  return Response.json(
    { usdc: formatUsdc(config.grant.usdc), sol: sol(config.grant.lamports) },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export async function POST(request: Request) {
  if (!config || !(await testCluster())) return off();
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(((await request.json()) as { wallet?: string }).wallet ?? '');
  } catch {
    return Response.json(
      { error: 'bad_request', detail: 'wallet must be a base58 public key' },
      { status: 400 },
    );
  }
  const release = limits.acquire(request.headers);
  if (!release) {
    return Response.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'retry-after': '60' } },
    );
  }
  try {
    const faucet = readKeypair(config.keypair);
    const mint = DEPLOYMENT.usdcMint;
    const ata = associatedTokenAddress(wallet, mint);
    const [mintInfo, ataInfo, walletInfo] = await connection.getMultipleAccountsInfo([
      mint,
      ata,
      wallet,
    ]);
    // Only a faucet that holds this deployment's mint authority hands anything out.
    if (!mintInfo || !decodeMint(mintInfo.data).mintAuthority?.equals(faucet.publicKey)) {
      return off();
    }
    const give = topUp(
      {
        usdc: ataInfo ? decodeTokenAccount(ataInfo.data).amount : 0n,
        lamports: BigInt(walletInfo?.lamports ?? 0),
      },
      config.grant,
    );
    if (give.usdc === 0n && give.lamports === 0n) {
      return Response.json({ error: 'enough' }, { status: 409 });
    }
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
    const tx = new Transaction({ feePayer: faucet.publicKey, blockhash, lastValidBlockHeight });
    if (give.usdc > 0n) {
      tx.add(
        createAssociatedTokenAccountIdempotentIx(faucet.publicKey, wallet, mint),
        mintToIx(mint, ata, faucet.publicKey, give.usdc),
      );
    }
    if (give.lamports > 0n) {
      tx.add(
        SystemProgram.transfer({
          fromPubkey: faucet.publicKey,
          toPubkey: wallet,
          lamports: give.lamports,
        }),
      );
    }
    tx.sign(faucet);
    const signature = await connection.sendRawTransaction(tx.serialize());
    await confirmSignature(connection, signature, lastValidBlockHeight);
    return Response.json({ usdc: formatUsdc(give.usdc), sol: sol(give.lamports), signature });
  } catch (e) {
    logUpstreamError('faucet', e);
    return Response.json({ error: 'faucet_unavailable' }, { status: 502 });
  } finally {
    release();
  }
}
