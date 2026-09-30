// The few SPL Token and Associated Token Account instructions Kiss needs, encoded directly
// (ADR 0014: classic SPL Token only).
import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import { ByteReader, ByteWriter } from './bytes.ts';

export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
);
export const MINT_SIZE = 82;
export const TOKEN_ACCOUNT_SIZE = 165;

export function associatedTokenAddress(owner: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

/** Creates `owner`'s associated token account if it doesn't exist; a no-op if it does. */
export function createAssociatedTokenAccountIdempotentIx(
  payer: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: associatedTokenAddress(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

/** `InitializeMint2` (instruction 20): no rent sysvar, no freeze authority. */
export function initializeMint2Ix(
  mint: PublicKey,
  decimals: number,
  mintAuthority: PublicKey,
): TransactionInstruction {
  const data = new ByteWriter(35).u8(20).u8(decimals).raw(mintAuthority.toBytes(), 32).u8(0);
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [{ pubkey: mint, isSigner: false, isWritable: true }],
    data: Buffer.from(data.done()),
  });
}

/** `MintTo` (instruction 7). */
export function mintToIx(
  mint: PublicKey,
  destination: PublicKey,
  authority: PublicKey,
  amount: bigint,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(new ByteWriter(9).u8(7).u64(amount).done()),
  });
}

/** `TransferChecked` (instruction 12). */
export function transferCheckedIx(
  source: PublicKey,
  mint: PublicKey,
  destination: PublicKey,
  owner: PublicKey,
  amount: bigint,
  decimals: number,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(new ByteWriter(10).u8(12).u64(amount).u8(decimals).done()),
  });
}

export interface TokenAccount {
  mint: PublicKey;
  owner: PublicKey;
  amount: bigint;
  /** 0 uninitialized, 1 initialized, 2 frozen. */
  state: number;
}

export function decodeTokenAccount(data: Uint8Array): TokenAccount {
  if (data.length !== TOKEN_ACCOUNT_SIZE) throw new RangeError('not an SPL token account');
  const r = new ByteReader(data);
  const mint = new PublicKey(r.raw(32));
  const owner = new PublicKey(r.raw(32));
  const amount = r.u64();
  // Then the delegate (a 4-byte option tag and a key), then the state byte.
  return { mint, owner, amount, state: data[108] ?? 0 };
}

export interface Mint {
  /** Who can mint more; null once the authority is revoked. */
  mintAuthority: PublicKey | null;
  supply: bigint;
  decimals: number;
}

export function decodeMint(data: Uint8Array): Mint {
  if (data.length !== MINT_SIZE) throw new RangeError('not an SPL mint');
  const r = new ByteReader(data);
  // A COption: a u32 tag, then the key whether or not it is set.
  const hasAuthority = r.u32() === 1;
  const authority = new PublicKey(r.raw(32));
  return { mintAuthority: hasAuthority ? authority : null, supply: r.u64(), decimals: r.u8() };
}
