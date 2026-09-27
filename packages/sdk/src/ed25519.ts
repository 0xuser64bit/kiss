import { Ed25519Program, PublicKey, type TransactionInstruction } from '@solana/web3.js';

/**
 * The Ed25519-program instruction that must sit directly before `fill_quote`: one signature, the
 * key, signature and message all in its own data, every instruction index `0xFFFF` (PROTOCOL.md
 * §6.3). web3.js builds exactly that layout.
 */
export function ed25519Instruction(
  publicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): TransactionInstruction {
  return Ed25519Program.createInstructionWithPublicKey({
    publicKey: new PublicKey(publicKey).toBytes(),
    message,
    signature,
  });
}

/** Verifies an Ed25519 signature with WebCrypto (Node 24 and current browsers). */
export async function verifyEd25519(
  publicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): Promise<boolean> {
  try {
    // Copies: WebCrypto's DOM typing accepts only ArrayBuffer-backed views.
    const key = await crypto.subtle.importKey('raw', new Uint8Array(publicKey), 'Ed25519', false, [
      'verify',
    ]);
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      new Uint8Array(signature),
      new Uint8Array(message),
    );
  } catch {
    return false;
  }
}
