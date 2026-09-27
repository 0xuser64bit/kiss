import { PublicKey } from '@solana/web3.js';
import { ByteWriter } from './bytes.ts';
import { BPF_LOADER_UPGRADEABLE_ID, SEEDS } from './constants.ts';

const find = (seeds: Uint8Array[], programId: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds, programId)[0];

export const configPda = (programId: PublicKey) => find([SEEDS.config], programId);
export const vaultPda = (programId: PublicKey) => find([SEEDS.vault], programId);
export const makerPda = (programId: PublicKey, authority: PublicKey) =>
  find([SEEDS.maker, authority.toBytes()], programId);
/** `[b"cover", maker authority, nonce as u64 little-endian]`. */
export const coverPda = (programId: PublicKey, makerAuthority: PublicKey, nonce: bigint) =>
  find([SEEDS.cover, makerAuthority.toBytes(), new ByteWriter(8).u64(nonce).done()], programId);
/** The program's `ProgramData` account under the upgradeable loader. */
export const programDataPda = (programId: PublicKey) =>
  find([programId.toBytes()], BPF_LOADER_UPGRADEABLE_ID);
