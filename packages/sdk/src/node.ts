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

/**
 * A Solana keypair: a file holding a JSON array of 64 bytes (`~/` expands to the home directory),
 * or that array itself, as hosts hold secrets in environment variables. Errors never repeat an
 * inline key.
 */
export function readKeypair(pathOrJson: string): Keypair {
  const inline = pathOrJson.trim().startsWith('[');
  const resolved = pathOrJson.startsWith('~/') ? `${homedir()}${pathOrJson.slice(1)}` : pathOrJson;
  const what = inline ? 'the inline keypair' : `keypair file ${resolved}`;
  let text = pathOrJson;
  if (!inline) {
    try {
      text = readFileSync(resolved, 'utf8');
    } catch (e) {
      throw new Error(`cannot read ${what}: ${(e as Error).message}`);
    }
  }
  let bytes: unknown;
  try {
    bytes = JSON.parse(text);
  } catch {
    // Not the parser's message: V8 quotes the input in it, and the input is a secret.
    throw new Error(`${what} is not JSON`);
  }
  if (
    !Array.isArray(bytes) ||
    bytes.length !== 64 ||
    !bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)
  ) {
    throw new Error(`${what} is not a 64-byte array`);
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

/** A required environment variable, or a clear error naming it. */
export function env(name: string, fallback?: string): string {
  const value = process.env[name]?.trim();
  if (value) return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`missing environment variable ${name} (see .env.example)`);
}

/** A numeric environment variable within [min, max]. */
export function envNumber(name: string, fallback: number, min = -Infinity, max = Infinity): number {
  const raw = process.env[name]?.trim();
  const value = raw ? Number(raw) : fallback;
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a number in [${min}, ${max}], got ${raw}`);
  }
  return value;
}

/** A comma-separated environment variable. */
export function envList(name: string, fallback = ''): string[] {
  return env(name, fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * One JSON object per line on stdout; errors on stderr. Callers never pass secrets on purpose, but
 * error messages can carry them (node-fetch's quote the request URL, and a provider's RPC URL holds
 * its API key), so every value in `secrets` is redacted from each line.
 */
export function logger(service: string, secrets: ReadonlyArray<string | undefined> = []) {
  const redact = secrets.filter((s): s is string => Boolean(s && s.length >= 8));
  const write = (
    level: 'info' | 'warn' | 'error',
    event: string,
    fields: Record<string, unknown> = {},
  ) => {
    const line = JSON.stringify(
      { t: new Date().toISOString(), level, service, event, ...fields },
      (_k, v) => (typeof v === 'bigint' ? v.toString() : v),
    );
    (level === 'error' ? process.stderr : process.stdout).write(`${scrub(line)}\n`);
  };
  const scrub = (text: string) => {
    let out = text;
    for (const secret of redact) out = out.replaceAll(secret, '<redacted>');
    return out;
  };
  return {
    /** `text` with every secret redacted: for anything shown outside the logs, like /health. */
    redact: scrub,
    info: (event: string, fields?: Record<string, unknown>) => write('info', event, fields),
    warn: (event: string, fields?: Record<string, unknown>) => write('warn', event, fields),
    error: (event: string, fields?: Record<string, unknown>) => write('error', event, fields),
  };
}
export type Logger = ReturnType<typeof logger>;

/**
 * Per-client token buckets: `burst` requests at once, refilled at `perSecond`. A client whose
 * bucket has refilled is forgotten, so memory follows active clients only; past `maxClients` active
 * ones, newcomers are refused until some go idle, and existing clients keep their limits.
 */
export function rateLimiter(o: {
  burst: number;
  perSecond: number;
  maxClients: number;
  now?: () => number;
}): (client: string) => boolean {
  const now = o.now ?? (() => Date.now() / 1000);
  const buckets = new Map<string, { tokens: number; at: number }>();
  const refill = (b: { tokens: number; at: number }, t: number) =>
    Math.min(o.burst, b.tokens + (t - b.at) * o.perSecond);
  return (client) => {
    const t = now();
    let b = buckets.get(client);
    if (!b) {
      if (buckets.size >= o.maxClients) {
        for (const [key, idle] of buckets) if (refill(idle, t) >= o.burst) buckets.delete(key);
        if (buckets.size >= o.maxClients) return false;
      }
      b = { tokens: o.burst, at: t };
      buckets.set(client, b);
    }
    b.tokens = refill(b, t);
    b.at = t;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  };
}

/**
 * The client address in an `X-Forwarded-For` header: its last entry, the one the trusted proxy in
 * front of us appended. Entries to its left come from the client and can be anything.
 */
export function forwardedClient(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header.join(',') : header;
  return value?.split(',').at(-1)?.trim() || undefined;
}
