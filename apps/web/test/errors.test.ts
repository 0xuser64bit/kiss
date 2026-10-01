import { describe, expect, it } from 'vitest';
import { readableError } from '../src/lib/hooks.ts';

describe('readableError', () => {
  it('turns a throttled RPC answer into words', () => {
    const raw = new Error(
      'failed to get info about account 4D1X…: Error: 429 : {"jsonrpc":"2.0","error":{"code": 429, "message":"Too many requests for a specific RPC call"}}',
    );
    expect(readableError(raw)).toBe(
      'The devnet RPC is rate-limiting this browser for a moment; retrying.',
    );
  });

  it('names a network failure', () => {
    expect(readableError(new TypeError('Failed to fetch'))).toBe(
      'The network request failed; retrying.',
    );
  });

  it('keeps a short message and clips a long one', () => {
    expect(readableError(new Error('The price service is unavailable.'))).toBe(
      'The price service is unavailable.',
    );
    const long = readableError(new Error('x'.repeat(400)));
    expect(long.length).toBe(158);
    expect(long.endsWith('…')).toBe(true);
  });
});
