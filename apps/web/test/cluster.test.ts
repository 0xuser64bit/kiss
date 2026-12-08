import { describe, expect, it } from 'vitest';
import { checkedCluster, parseCluster } from '../src/lib/cluster.ts';

describe('public cluster configuration (SECURITY.md A3-7)', () => {
  it('accepts the three clusters, ignoring surrounding whitespace', () => {
    expect(parseCluster('devnet')).toBe('devnet');
    expect(parseCluster(' localnet ')).toBe('localnet');
    expect(parseCluster('mainnet')).toBe('mainnet');
    expect(parseCluster(undefined)).toBeUndefined();
    expect(parseCluster('')).toBeUndefined();
  });

  it('defaults a build with no deployment overrides to the public devnet deployment', () => {
    expect(checkedCluster({})).toBe('devnet');
    expect(checkedCluster({ NEXT_PUBLIC_SOLANA_CLUSTER: '  ' })).toBe('devnet');
  });

  it('refuses an unknown name instead of silently rendering it as devnet', () => {
    for (const cluster of ['mainnet-beta', 'Devnet', 'local', 'testnet']) {
      expect(() => checkedCluster({ NEXT_PUBLIC_SOLANA_CLUSTER: cluster })).toThrow(
        /NEXT_PUBLIC_SOLANA_CLUSTER must be devnet, localnet or mainnet/,
      );
    }
  });

  it('refuses a custom deployment that did not name its cluster', () => {
    for (const name of [
      'NEXT_PUBLIC_SOLANA_RPC_URL',
      'NEXT_PUBLIC_KISS_PROGRAM_ID',
      'NEXT_PUBLIC_USDC_MINT',
    ]) {
      expect(() => checkedCluster({ [name]: 'custom' })).toThrow(
        /NEXT_PUBLIC_SOLANA_CLUSTER must name the cluster/,
      );
    }
  });

  it('accepts a custom deployment once its cluster is named', () => {
    expect(
      checkedCluster({
        NEXT_PUBLIC_SOLANA_CLUSTER: 'mainnet',
        NEXT_PUBLIC_SOLANA_RPC_URL: 'https://api.mainnet-beta.solana.com',
        NEXT_PUBLIC_KISS_PROGRAM_ID: '2Rg7a72ScjSoZhcwbAEm2pNxkJbtAimtZdCmQs1qL4N7',
        NEXT_PUBLIC_USDC_MINT: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      }),
    ).toBe('mainnet');
  });
});
