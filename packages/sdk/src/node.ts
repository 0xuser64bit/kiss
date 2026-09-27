// Node-only helpers: keypair files and Ed25519 signing with node:crypto. Kept out of the main
// entry so the SDK stays browser-safe. Never log, return or persist key material.
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { Keypair, type PublicKey } from '@solana/web3.js';

/** PKCS#8 DER prefix for a raw 32-byte Ed25519 seed. */
const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

export interface Ed25519Signer {
  publicKey: PublicKey;
  sign(message: Uint8Array): Uint8Array;
}

/** A Solana keypair file (a JSON array of 64 bytes); `~/` expands to the home directory. */
export function readKeypair(path: string): Keypair {
  const resolved = path.startsWith('~/') ? `${homedir()}${path.slice(1)}` : path;
  let bytes: number[];
  try {
    bytes = JSON.parse(readFileSync(resolved, 'utf8'));
  } catch (e) {
    throw new Error(`cannot read keypair file ${resolved}: ${(e as Error).message}`);
  }
  if (!Array.isArray(bytes) || bytes.length !== 64) {
    throw new Error(`keypair file ${resolved} is not a 64-byte array`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(bytes));
}

/** Signs raw bytes (RFC 8032, no prehash) with the keypair's seed, its first 32 bytes. */
export function ed25519Signer(keypair: Keypair): Ed25519Signer {
  const key = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_PREFIX, keypair.secretKey.subarray(0, 32)]),
    format: 'der',
    type: 'pkcs8',
  });
  return {
    publicKey: keypair.publicKey,
    sign: (message) => new Uint8Array(sign(null, message, key)),
  };
}
