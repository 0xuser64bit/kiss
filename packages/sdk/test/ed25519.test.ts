import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ed25519Instruction, toHex, verifyEd25519 } from '../src/index.ts';
import { ed25519Signer } from '../src/node.ts';
import { GOLDEN_MESSAGE, GOLDEN_SIGNATURE, MAKER } from './helpers.ts';

describe('Ed25519 (PROTOCOL.md §6.3–6.4)', () => {
  it('signs the golden message to the golden signature', () => {
    expect(toHex(ed25519Signer(MAKER).sign(GOLDEN_MESSAGE))).toBe(toHex(GOLDEN_SIGNATURE));
  });

  it('builds the golden instruction data', () => {
    const ix = ed25519Instruction(MAKER.publicKey.toBytes(), GOLDEN_MESSAGE, GOLDEN_SIGNATURE);
    expect(ix.data).toHaveLength(341);
    expect(toHex(ix.data.subarray(0, 16))).toBe('01003000ffff1000ffff7000e500ffff');
    expect(createHash('sha256').update(ix.data).digest('hex')).toBe(
      'c8aced5a3eb0110459d4276d74796fb420c0baef6701558ecc1e2df7ce65ba15',
    );
    expect(ix.programId.toBase58()).toBe('Ed25519SigVerify111111111111111111111111111');
    expect(ix.keys).toHaveLength(0);
  });

  it('verifies with WebCrypto and rejects any altered byte', async () => {
    const key = MAKER.publicKey.toBytes();
    expect(await verifyEd25519(key, GOLDEN_MESSAGE, GOLDEN_SIGNATURE)).toBe(true);
    const message = GOLDEN_MESSAGE.slice();
    message.set([(message[205] ?? 0) ^ 1], 205);
    expect(await verifyEd25519(key, message, GOLDEN_SIGNATURE)).toBe(false);
    const signature = GOLDEN_SIGNATURE.slice();
    signature.set([(signature[0] ?? 0) ^ 1], 0);
    expect(await verifyEd25519(key, GOLDEN_MESSAGE, signature)).toBe(false);
    expect(await verifyEd25519(new Uint8Array(31), GOLDEN_MESSAGE, GOLDEN_SIGNATURE)).toBe(false);
  });
});
