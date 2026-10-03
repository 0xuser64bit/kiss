import {
  type AccountMeta,
  type PublicKey,
  SystemProgram,
  TransactionInstruction,
} from '@solana/web3.js';
import { ByteWriter } from './bytes.ts';
import { DISCRIMINATORS, SYSVAR_INSTRUCTIONS_ID } from './constants.ts';
import { configPda, coverPda, makerPda, programDataPda, vaultPda } from './pda.ts';
import { TOKEN_PROGRAM_ID } from './spl.ts';

/** Where a Kiss deployment lives: the program and the USDC mint fixed at `initialize`. */
export interface Deployment {
  programId: PublicKey;
  usdcMint: PublicKey;
}

const meta = (pubkey: PublicKey, isWritable = false, isSigner = false): AccountMeta => ({
  pubkey,
  isSigner,
  isWritable,
});

const ix = (programId: PublicKey, keys: AccountMeta[], data: Uint8Array) =>
  new TransactionInstruction({ programId, keys, data: Buffer.from(data) });

const withDiscriminator = (discriminator: Uint8Array, size: number) =>
  new ByteWriter(8 + size).raw(discriminator, 8);

export interface InitializeArgs {
  maxPayout: bigint;
  maxConfBps: number;
  startDelaySecs: number;
  graceSecs: number;
}

/** PROTOCOL.md §2, devnet values. */
export const DEVNET_CONFIG: InitializeArgs = {
  maxPayout: 1_000_000_000n,
  maxConfBps: 50,
  startDelaySecs: 3,
  graceSecs: 600,
};

export function initializeIx(d: Deployment, admin: PublicKey, args: InitializeArgs) {
  const data = withDiscriminator(DISCRIMINATORS.initialize, 18)
    .u64(args.maxPayout)
    .u16(args.maxConfBps)
    .u32(args.startDelaySecs)
    .u32(args.graceSecs)
    .done();
  return ix(
    d.programId,
    [
      meta(admin, true, true),
      meta(configPda(d.programId), true),
      meta(d.usdcMint),
      meta(vaultPda(d.programId), true),
      meta(d.programId),
      meta(programDataPda(d.programId)),
      meta(TOKEN_PROGRAM_ID),
      meta(SystemProgram.programId),
    ],
    data,
  );
}

export interface UpdateConfigArgs {
  maxPayout?: bigint;
  maxConfBps?: number;
  startDelaySecs?: number;
  graceSecs?: number;
  paused?: boolean;
}

export function updateConfigIx(programId: PublicKey, admin: PublicKey, args: UpdateConfigArgs) {
  const size =
    (args.maxPayout === undefined ? 1 : 9) +
    (args.maxConfBps === undefined ? 1 : 3) +
    (args.startDelaySecs === undefined ? 1 : 5) +
    (args.graceSecs === undefined ? 1 : 5) +
    (args.paused === undefined ? 1 : 2);
  const w = withDiscriminator(DISCRIMINATORS.updateConfig, size);
  args.maxPayout === undefined ? w.u8(0) : w.u8(1).u64(args.maxPayout);
  args.maxConfBps === undefined ? w.u8(0) : w.u8(1).u16(args.maxConfBps);
  args.startDelaySecs === undefined ? w.u8(0) : w.u8(1).u32(args.startDelaySecs);
  args.graceSecs === undefined ? w.u8(0) : w.u8(1).u32(args.graceSecs);
  args.paused === undefined ? w.u8(0) : w.u8(1).u8(args.paused ? 1 : 0);
  return ix(programId, [meta(admin, false, true), meta(configPda(programId), true)], w.done());
}

export function makerDepositIx(
  d: Deployment,
  authority: PublicKey,
  authorityUsdc: PublicKey,
  amount: bigint,
) {
  return ix(
    d.programId,
    [
      meta(authority, true, true),
      meta(configPda(d.programId)),
      meta(makerPda(d.programId, authority), true),
      meta(authorityUsdc, true),
      meta(vaultPda(d.programId), true),
      meta(d.usdcMint),
      meta(TOKEN_PROGRAM_ID),
      meta(SystemProgram.programId),
    ],
    withDiscriminator(DISCRIMINATORS.makerDeposit, 8).u64(amount).done(),
  );
}

export function makerWithdrawIx(
  d: Deployment,
  authority: PublicKey,
  authorityUsdc: PublicKey,
  amount: bigint,
) {
  return ix(
    d.programId,
    [
      meta(authority, false, true),
      meta(configPda(d.programId)),
      meta(makerPda(d.programId, authority), true),
      meta(authorityUsdc, true),
      meta(vaultPda(d.programId), true),
      meta(d.usdcMint),
      meta(TOKEN_PROGRAM_ID),
    ],
    withDiscriminator(DISCRIMINATORS.makerWithdraw, 8).u64(amount).done(),
  );
}

/** `fill_quote(nonce)` against `makerAuthority`'s account. Must follow the Ed25519 instruction. */
export function fillQuoteIx(
  d: Deployment,
  buyer: PublicKey,
  buyerUsdc: PublicKey,
  makerAuthority: PublicKey,
  nonce: bigint,
) {
  return ix(
    d.programId,
    [
      meta(buyer, true, true),
      meta(configPda(d.programId)),
      meta(makerPda(d.programId, makerAuthority), true),
      meta(coverPda(d.programId, makerAuthority, nonce), true),
      meta(buyerUsdc, true),
      meta(vaultPda(d.programId), true),
      meta(d.usdcMint),
      meta(SYSVAR_INSTRUCTIONS_ID),
      meta(TOKEN_PROGRAM_ID),
      meta(SystemProgram.programId),
    ],
    withDiscriminator(DISCRIMINATORS.fillQuote, 8).u64(nonce).done(),
  );
}

/** Permissionless: pays `cover.buyer` into `buyerUsdc`, which the buyer must own. */
export function proveTouchIx(
  d: Deployment,
  cover: PublicKey,
  priceUpdate: PublicKey,
  buyerUsdc: PublicKey,
) {
  return ix(
    d.programId,
    [
      meta(cover, true),
      meta(priceUpdate),
      meta(configPda(d.programId)),
      meta(vaultPda(d.programId), true),
      meta(buyerUsdc, true),
      meta(d.usdcMint),
      meta(TOKEN_PROGRAM_ID),
    ],
    withDiscriminator(DISCRIMINATORS.proveTouch, 0).done(),
  );
}

/** Permissionless, after `window_end + grace`. */
export function settleExpiredIx(programId: PublicKey, cover: PublicKey, makerAuthority: PublicKey) {
  return ix(
    programId,
    [meta(cover, true), meta(makerPda(programId, makerAuthority), true)],
    withDiscriminator(DISCRIMINATORS.settleExpired, 0).done(),
  );
}

/** The buyer closes a settled cover past its proof deadline and takes its rent back (ADR 0017). */
export function closeCoverIx(programId: PublicKey, cover: PublicKey, buyer: PublicKey) {
  return ix(
    programId,
    [meta(buyer, true, true), meta(cover, true)],
    withDiscriminator(DISCRIMINATORS.closeCover, 0).done(),
  );
}
