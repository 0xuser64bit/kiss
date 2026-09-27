import { ComputeBudgetProgram, type PublicKey, type TransactionInstruction } from '@solana/web3.js';
import { ed25519Instruction } from './ed25519.ts';
import { type Deployment, fillQuoteIx } from './instructions.ts';
import { decodeQuote } from './quote.ts';
import { associatedTokenAddress } from './spl.ts';

export const FILL_COMPUTE_UNITS = 100_000;

/**
 * The fill transaction's instructions (PROTOCOL.md §7): compute budget, then the Ed25519 check
 * of the signed quote, then `fill_quote`, with nothing between the last two. The buyer must be
 * the quote's buyer; the premium comes from the buyer's USDC associated token account unless
 * another account is given.
 */
export function fillInstructions(params: {
  deployment: Deployment;
  buyer: PublicKey;
  message: Uint8Array;
  signature: Uint8Array;
  buyerUsdc?: PublicKey;
  computeUnitPriceMicroLamports?: number;
}): TransactionInstruction[] {
  const { deployment, buyer, message, signature } = params;
  const quote = decodeQuote(message);
  if (!quote.buyer.equals(buyer)) throw new Error('the quote is for another buyer');
  const buyerUsdc = params.buyerUsdc ?? associatedTokenAddress(buyer, deployment.usdcMint);
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: FILL_COMPUTE_UNITS }),
    ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: params.computeUnitPriceMicroLamports ?? 0,
    }),
    ed25519Instruction(quote.maker.toBytes(), message, signature),
    fillQuoteIx(deployment, buyer, buyerUsdc, quote.maker, quote.nonce),
  ];
}
