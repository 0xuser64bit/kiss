// POST /api/dev/faucet {wallet}: local development only. Funds the dev wallet with SOL and test USDC
// on a local validator, using the mint authority `pnpm dev:local` wrote. Answers 404 anywhere else.
import {
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotentIx,
  mintToIx,
} from '@kiss/sdk';
import { readKeypair } from '@kiss/sdk/node';
import { Connection, LAMPORTS_PER_SOL, PublicKey, Transaction } from '@solana/web3.js';

function local(): { rpc: string; mint: PublicKey; authority: string } | undefined {
  const rpc = process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? '';
  const authority = process.env.LOCAL_FAUCET_KEYPAIR;
  const mint = process.env.NEXT_PUBLIC_USDC_MINT;
  if (process.env.NEXT_PUBLIC_SOLANA_CLUSTER !== 'localnet' || !authority || !mint)
    return undefined;
  const host = (() => {
    try {
      return new URL(rpc).hostname;
    } catch {
      return '';
    }
  })();
  if (host !== '127.0.0.1' && host !== 'localhost') return undefined;
  return { rpc, mint: new PublicKey(mint), authority };
}

export async function POST(request: Request) {
  const cfg = local();
  if (!cfg) return new Response(null, { status: 404 });
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(((await request.json()) as { wallet?: string }).wallet ?? '');
  } catch {
    return Response.json({ error: 'bad_request' }, { status: 400 });
  }
  const connection = new Connection(cfg.rpc, 'confirmed');
  const authority = readKeypair(cfg.authority);
  await connection.confirmTransaction(
    await connection.requestAirdrop(wallet, 2 * LAMPORTS_PER_SOL),
  );
  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentIx(authority.publicKey, wallet, cfg.mint),
    mintToIx(
      cfg.mint,
      associatedTokenAddress(wallet, cfg.mint),
      authority.publicKey,
      1_000_000_000n,
    ),
  );
  const signature = await connection.sendTransaction(tx, [authority]);
  await connection.confirmTransaction(signature, 'confirmed');
  return Response.json({ ok: true, usdc: '1000', sol: '2' });
}
