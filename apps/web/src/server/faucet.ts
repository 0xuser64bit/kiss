// The test-USDC faucet: on devnet and local validators only, it tops a wallet up with the
// deployment's test mint and a little SOL, so anyone can go from connecting a wallet to an armed
// cover in a minute. Its key is the test mint's authority and holds a small SOL float; nothing of
// value. It never runs on mainnet (SECURITY.md S28).
import { parseUsdc } from '@kiss/sdk';

export interface Grant {
  /** Test USDC base units. */
  usdc: bigint;
  lamports: bigint;
}

/** Devnet's genesis hash: the faucet sends only to a cluster that proves it is devnet, or local. */
export const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';

/**
 * What to send a wallet holding `held`: each asset in full, but only while the wallet holds less
 * than half a grant of it. A wallet can't pile up test money by asking again and again.
 */
export function topUp(held: Grant, grant: Grant): Grant {
  return {
    usdc: held.usdc * 2n < grant.usdc ? grant.usdc : 0n,
    lamports: held.lamports * 2n < grant.lamports ? grant.lamports : 0n,
  };
}

export interface FaucetConfig {
  /** The mint authority's keypair: a file path, or the JSON array itself (a host secret). */
  keypair: string;
  grant: Grant;
}

/** The faucet's settings, or undefined when it is off: no key, or a mainnet build. */
export function faucetConfig(env: Record<string, string | undefined>): FaucetConfig | undefined {
  const keypair = env.FAUCET_KEYPAIR?.trim();
  if (!keypair || env.NEXT_PUBLIC_SOLANA_CLUSTER?.trim() === 'mainnet') return undefined;
  const sol = Number(env.FAUCET_SOL?.trim() || '0.02');
  if (!(sol >= 0 && sol <= 10)) throw new RangeError('FAUCET_SOL must be between 0 and 10');
  return {
    keypair,
    grant: {
      usdc: parseUsdc(env.FAUCET_USDC?.trim() || '100'),
      lamports: BigInt(Math.round(sol * 1e9)),
    },
  };
}
