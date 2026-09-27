import { readFileSync } from 'node:fs';
import { Keypair, PublicKey } from '@solana/web3.js';
import { fromHex, type Quote } from '../src/index.ts';

/** The IDL `anchor build` wrote, copied by `pnpm program:build`. */
export const IDL = JSON.parse(
  readFileSync(new URL('../src/idl/kiss.json', import.meta.url), 'utf8'),
) as {
  address: string;
  instructions: Array<{
    name: string;
    discriminator: number[];
    accounts: Array<{ name: string; writable?: boolean; signer?: boolean; address?: string }>;
    args: Array<{ name: string; type: unknown }>;
  }>;
  accounts: Array<{ name: string; discriminator: number[] }>;
  errors: Array<{ code: number; name: string; msg: string }>;
  constants: Array<{ name: string; type: unknown; value: string }>;
};

/** Public test keys from PROTOCOL.md §6.4: seeds of 32 bytes of 0x01 (maker) and 0x02 (buyer). */
export const MAKER = Keypair.fromSeed(new Uint8Array(32).fill(1));
export const BUYER = Keypair.fromSeed(new Uint8Array(32).fill(2));

export const GOLDEN_MESSAGE = fromHex(
  '4b4953535f51554f54455f303030303111111111111111111111111111111111111111111111111111111111111111113b442cb3912157f13a933d0134282d032b5ffecd01a2dbf1b7790608df002ea78a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d000004f54304000000f8ffffff802ec86a0000000000e1f50500000000fef70700000000000addc66a000000002a00000000000000',
);
export const GOLDEN_SIGNATURE = fromHex(
  '80ae2ff3fc6d4e309af711f25ad1970031355db8b1d394268bb2348cfad6ad379b2b11e0f3cb62093e760e08269135dd02ca5d1c19c8d5715cfe9a779c484106',
);

export const GOLDEN_QUOTE: Quote = {
  programId: new PublicKey(new Uint8Array(32).fill(0x11)),
  usdcMint: new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'),
  maker: MAKER.publicKey,
  buyer: BUYER.publicKey,
  feedId: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
  direction: 'down',
  barrier: 18_320_000_000n,
  expo: -8,
  windowEnd: 1_791_504_000,
  payout: 100_000_000n,
  premium: 522_238n,
  validUntil: 1_791_417_610,
  nonce: 42n,
};
