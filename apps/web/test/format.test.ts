import { describe, expect, it } from 'vitest';
import { hostOf } from '../src/lib/format.ts';

describe('hostOf', () => {
  it('reads the host of a configured URL', () => {
    expect(hostOf('https://92-4-67-109.sslip.io/maker-a')).toBe('92-4-67-109.sslip.io');
    expect(hostOf('http://127.0.0.1:8787')).toBe('127.0.0.1:8787');
  });

  it('falls back to the raw string when the URL is malformed', () => {
    expect(hostOf('not a url')).toBe('not a url');
  });
});
