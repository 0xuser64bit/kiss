import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { ByteWriter, decodeMint, MINT_SIZE } from '../src/index.ts';
import { readKeypair } from '../src/node.ts';

describe('readKeypair', () => {
  const key = Keypair.fromSeed(new Uint8Array(32).fill(7));
  const json = JSON.stringify(Array.from(key.secretKey));

  it('reads a keypair file, or the same JSON inline (a host secret)', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'kiss-key-')), 'k.json');
    writeFileSync(path, json);
    expect(readKeypair(path).publicKey.equals(key.publicKey)).toBe(true);
    expect(readKeypair(` ${json}\n`).publicKey.equals(key.publicKey)).toBe(true);
  });

  it('never repeats a key in its errors, inline or from a malformed file', () => {
    const errorOf = (input: string) => {
      try {
        readKeypair(input);
      } catch (e) {
        return (e as Error).message;
      }
      return 'no error';
    };
    const short = JSON.stringify(Array.from(key.secretKey).slice(0, 63));
    const truncated = json.slice(0, -1); // V8's JSON.parse error would quote this
    expect(errorOf(short)).toBe('the inline keypair is not a 64-byte array');
    expect(errorOf(JSON.stringify([...key.secretKey.slice(1), 999]))).toBe(
      'the inline keypair is not a 64-byte array',
    );
    expect(errorOf(truncated)).toBe('the inline keypair is not JSON');
    const path = join(mkdtempSync(join(tmpdir(), 'kiss-key-')), 'bad.json');
    writeFileSync(path, truncated);
    expect(errorOf(path)).toBe(`keypair file ${path} is not JSON`);
  });
});

describe('decodeMint', () => {
  const mint = (authority: Keypair | null) => {
    const w = new ByteWriter(MINT_SIZE)
      .u32(authority ? 1 : 0)
      .raw((authority ?? Keypair.fromSeed(new Uint8Array(32))).publicKey.toBytes(), 32)
      .u64(1_000_000n)
      .u8(6)
      .u8(1)
      .u32(0)
      .raw(new Uint8Array(32), 32);
    return w.done();
  };

  it('reads the mint authority, supply and decimals', () => {
    const authority = Keypair.fromSeed(new Uint8Array(32).fill(3));
    const m = decodeMint(mint(authority));
    expect(m.mintAuthority?.equals(authority.publicKey)).toBe(true);
    expect([m.supply, m.decimals]).toEqual([1_000_000n, 6]);
  });

  it('a revoked authority is null', () => {
    expect(decodeMint(mint(null)).mintAuthority).toBeNull();
  });
});

describe('logger', () => {
  it('redacts the secrets it was given, wherever they appear', async () => {
    const { logger } = await import('../src/node.ts');
    // A made-up provider URL: the key is a placeholder, not a credential.
    const url = 'https://devnet.example-rpc.com/?api-key=0123456789abcdef'; // gitleaks:allow
    const lines: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string) => {
      lines.push(chunk);
      return true;
    }) as unknown as typeof process.stdout.write;
    try {
      // node-fetch's network errors quote the whole URL, key included.
      logger('keeper', [url, '', undefined]).info('chain_read', {
        message: `request to ${url} failed, reason: getaddrinfo ENOTFOUND`,
      });
    } finally {
      process.stdout.write = write;
    }
    expect(lines.join('')).toContain('request to <redacted> failed');
    expect(lines.join('')).not.toContain('0123456789abcdef');
    // The same for text shown elsewhere, such as the keeper's public /health.
    expect(logger('keeper', [url]).redact(`request to ${url} failed`)).toBe(
      'request to <redacted> failed',
    );
  });
});
