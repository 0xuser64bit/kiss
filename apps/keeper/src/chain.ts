// Transactions the keeper sends: proofs (with the buyer's USDC account created if it is missing)
// and settlements, each a batch, each simulated by preflight before it costs a fee.
import {
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotentIx,
  type Deployment,
  proveTouchIx,
  settleExpiredIx,
} from '@kiss/sdk';
import {
  ComputeBudgetProgram,
  type Connection,
  type Keypair,
  type PublicKey,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import type { Watched } from './plan.ts';

/** Proof instructions for covers that one price-update account trips. */
export async function proofInstructions(
  connection: Connection,
  deployment: Deployment,
  payer: PublicKey,
  priceUpdate: PublicKey,
  covers: readonly Watched[],
): Promise<TransactionInstruction[]> {
  const atas = covers.map((w) => associatedTokenAddress(w.cover.buyer, deployment.usdcMint));
  const existing = await connection.getMultipleAccountsInfo(atas);
  const ixs: TransactionInstruction[] = [];
  covers.forEach((w, i) => {
    if (!existing[i]) {
      // The buyer closed its USDC account: recreate it, at the keeper's cost, so the payout lands.
      ixs.push(createAssociatedTokenAccountIdempotentIx(payer, w.cover.buyer, deployment.usdcMint));
    }
    ixs.push(proveTouchIx(deployment, w.address, priceUpdate, atas[i] as PublicKey));
  });
  return ixs;
}

export function settleInstructions(programId: PublicKey, covers: readonly Watched[]) {
  return covers.map((w) => settleExpiredIx(programId, w.address, w.cover.maker));
}

/** Sends one transaction, simulated first; returns the signature once confirmed. */
export async function send(
  connection: Connection,
  payer: Keypair,
  instructions: TransactionInstruction[],
  priorityMicroLamports: number,
  computeUnits = 400_000,
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const message = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnits }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityMicroLamports }),
      ...instructions,
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  tx.sign([payer]);
  const signature = await connection.sendTransaction(tx, { preflightCommitment: 'confirmed' });
  const result = await connection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    'confirmed',
  );
  if (result.value.err)
    throw new Error(`transaction ${signature} failed: ${JSON.stringify(result.value.err)}`);
  return signature;
}
