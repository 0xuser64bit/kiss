import { describe, expect, it } from 'vitest';
import { faucetConfig, topUp } from '../src/server/faucet.ts';

const grant = { usdc: 100_000_000n, lamports: 20_000_000n };

describe('test faucet (SECURITY.md S28)', () => {
  it('tops up only what the wallet is short of, in full', () => {
    expect(topUp({ usdc: 0n, lamports: 0n }, grant)).toEqual(grant);
    // Under half a grant still gets a whole one; half or more gets nothing.
    expect(topUp({ usdc: 49_999_999n, lamports: 9_999_999n }, grant)).toEqual(grant);
    expect(topUp({ usdc: 50_000_000n, lamports: 10_000_000n }, grant)).toEqual({
      usdc: 0n,
      lamports: 0n,
    });
    expect(topUp({ usdc: 500_000_000n, lamports: 0n }, grant)).toEqual({
      usdc: 0n,
      lamports: 20_000_000n,
    });
  });

  it('is off without a key, and always off in a mainnet build', () => {
    expect(faucetConfig({})).toBeUndefined();
    expect(
      faucetConfig({ FAUCET_KEYPAIR: '/k.json', NEXT_PUBLIC_SOLANA_CLUSTER: 'mainnet' }),
    ).toBeUndefined();
    expect(
      faucetConfig({ FAUCET_KEYPAIR: '/k.json', NEXT_PUBLIC_SOLANA_CLUSTER: 'devnet' }),
    ).toEqual({ keypair: '/k.json', grant });
    expect(
      faucetConfig({ FAUCET_KEYPAIR: '/k.json', FAUCET_USDC: '1000', FAUCET_SOL: '2' })?.grant,
    ).toEqual({ usdc: 1_000_000_000n, lamports: 2_000_000_000n });
    expect(() => faucetConfig({ FAUCET_KEYPAIR: '/k.json', FAUCET_SOL: '-1' })).toThrow();
  });
});
