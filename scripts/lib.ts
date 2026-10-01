// Helpers for the operational scripts. Nothing here reads or prints key material beyond the
// throwaway keys a local run generates for itself.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  associatedTokenAddress,
  confirmSignature,
  createAssociatedTokenAccountIdempotentIx,
  type Deployment,
  fetchCovers,
  fetchMakers,
  fetchVaultBalance,
  initializeMint2Ix,
  MINT_SIZE,
  mintToIx,
  type QuoteRequest,
  type QuoteResponse,
  TOKEN_PROGRAM_ID,
  type VerifiedQuote,
  verifyQuote,
} from '@kiss/sdk';
import {
  type Connection,
  Keypair,
  type PublicKey,
  SystemProgram,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';

export async function send(
  connection: Connection,
  payer: Keypair,
  instructions: TransactionInstruction[],
  signers: Keypair[] = [],
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const tx = new VersionedTransaction(
    new TransactionMessage({
      payerKey: payer.publicKey,
      recentBlockhash: blockhash,
      instructions,
    }).compileToV0Message(),
  );
  tx.sign([payer, ...signers]);
  const signature = await connection.sendTransaction(tx, { preflightCommitment: 'confirmed' });
  await confirmSignature(connection, signature, lastValidBlockHeight);
  return signature;
}

/** A fresh 6-decimal SPL Token mint (the tUSDC of ADR 0009). */
export async function createMint(
  connection: Connection,
  payer: Keypair,
  authority: PublicKey,
): Promise<PublicKey> {
  const mint = Keypair.generate();
  const lamports = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);
  await send(
    connection,
    payer,
    [
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: mint.publicKey,
        lamports,
        space: MINT_SIZE,
        programId: TOKEN_PROGRAM_ID,
      }),
      initializeMint2Ix(mint.publicKey, 6, authority),
    ],
    [mint],
  );
  return mint.publicKey;
}

/** Creates `owner`'s associated token account if needed, and mints `amount` into it. */
export async function fund(
  connection: Connection,
  payer: Keypair,
  mint: PublicKey,
  mintAuthority: Keypair,
  owner: PublicKey,
  amount: bigint,
): Promise<PublicKey> {
  const ata = associatedTokenAddress(owner, mint);
  await send(
    connection,
    payer,
    [
      createAssociatedTokenAccountIdempotentIx(payer.publicKey, owner, mint),
      mintToIx(mint, ata, mintAuthority.publicKey, amount),
    ],
    [mintAuthority],
  );
  return ata;
}

export async function tokenBalance(connection: Connection, account: PublicKey): Promise<bigint> {
  const { value } = await connection.getTokenAccountBalance(account, 'confirmed');
  return BigInt(value.amount);
}

/**
 * I1 from chain reads: vault == Σ free + Σ armed payouts. Anyone can send USDC to the vault, so a
 * live cluster can only promise ≥; a run that controls every transfer can demand equality.
 */
export async function solvency(connection: Connection, d: Deployment) {
  const [vault, makers, armed] = await Promise.all([
    fetchVaultBalance(connection, d.programId),
    fetchMakers(connection, d.programId),
    fetchCovers(connection, d.programId, { status: 'armed' }),
  ]);
  const free = makers.reduce((s, m) => s + m.free, 0n);
  const escrow = armed.reduce((s, c) => s + c.cover.payout, 0n);
  return { vault, free, escrow, exact: vault === free + escrow, solvent: vault >= free + escrow };
}

export function writeKeypair(dir: string, name: string, keypair: Keypair): string {
  const path = join(dir, `${name}.json`);
  writeFileSync(path, JSON.stringify(Array.from(keypair.secretKey)), { mode: 0o600 });
  return path;
}

export async function waitFor<T>(
  what: string,
  poll: () => Promise<T | undefined>,
  timeoutMs: number,
  everyMs = 500,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await poll().catch(() => undefined);
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

export const usd = (units: bigint) => (Number(units) / 1e6).toFixed(6);

/**
 * A read, tried again after a pause when the RPC blips (a 429, a dropped connection), up to
 * `attempts` times. Reads only: a transaction resent blindly could land twice.
 */
export async function retry<T>(read: () => Promise<T>, attempts = 4, pauseMs = 2_000): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await read();
    } catch (e) {
      if (i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, pauseMs * i));
    }
  }
}

/**
 * A quote race, as the web app runs it: ask every maker, decode and verify each signed answer
 * against the request, cheapest first. Refusals and failures come back with their reason.
 */
export async function askMakers(
  urls: readonly string[],
  request: QuoteRequest,
  d: Deployment,
  now: number,
): Promise<Array<{ url: string } & VerifiedQuote>> {
  const answers = await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(`${url}/quote`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok)
          return { url, ok: false as const, reason: `HTTP ${res.status} ${await res.text()}` };
        return {
          url,
          ...(await verifyQuote((await res.json()) as QuoteResponse, request, d, now)),
        };
      } catch (e) {
        return { url, ok: false as const, reason: (e as Error).message };
      }
    }),
  );
  const premium = (a: VerifiedQuote) => (a.ok ? a.quote.premium : BigInt(Number.MAX_SAFE_INTEGER));
  return answers.sort((a, b) => (premium(a) < premium(b) ? -1 : premium(a) > premium(b) ? 1 : 0));
}
