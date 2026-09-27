import {
  ComputeBudgetProgram,
  Ed25519Program,
  Keypair,
  PublicKey,
  Transaction,
} from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  associatedTokenAddress,
  coverPda,
  encodeQuote,
  fillInstructions,
  KISS_PROGRAM_ID,
} from '../src/index.ts';
import { ed25519Signer } from '../src/node.ts';
import { BUYER, GOLDEN_QUOTE, MAKER } from './helpers.ts';

const deployment = { programId: KISS_PROGRAM_ID, usdcMint: GOLDEN_QUOTE.usdcMint };
const message = encodeQuote({ ...GOLDEN_QUOTE, programId: KISS_PROGRAM_ID });
const signature = ed25519Signer(MAKER).sign(message);

describe('the fill transaction (PROTOCOL.md §7)', () => {
  it('is compute budget, compute price, Ed25519, fill_quote, in that order', () => {
    const ixs = fillInstructions({ deployment, buyer: BUYER.publicKey, message, signature });
    expect(ixs.map((ix) => ix.programId.toBase58())).toEqual([
      ComputeBudgetProgram.programId.toBase58(),
      ComputeBudgetProgram.programId.toBase58(),
      Ed25519Program.programId.toBase58(),
      KISS_PROGRAM_ID.toBase58(),
    ]);
    const fill = ixs[3];
    expect(fill?.keys[3]?.pubkey.equals(coverPda(KISS_PROGRAM_ID, MAKER.publicKey, 42n))).toBe(
      true,
    );
    expect(
      fill?.keys[4]?.pubkey.equals(associatedTokenAddress(BUYER.publicKey, deployment.usdcMint)),
    ).toBe(true);
  });

  it('fits in one legacy transaction with room to spare', () => {
    const ixs = fillInstructions({ deployment, buyer: BUYER.publicKey, message, signature });
    const tx = new Transaction({
      feePayer: BUYER.publicKey,
      recentBlockhash: new PublicKey(new Uint8Array(32).fill(7)).toBase58(),
    }).add(...ixs);
    tx.sign(BUYER);
    const size = tx.serialize().length;
    expect(size).toBeLessThanOrEqual(1_232);
    expect(size).toBeGreaterThan(850);
  });

  it('refuses to build a fill for someone else’s quote', () => {
    expect(() =>
      fillInstructions({ deployment, buyer: Keypair.generate().publicKey, message, signature }),
    ).toThrow(/another buyer/);
  });
});
