import type { NextConfig } from 'next';
import { PHASE_PRODUCTION_BUILD } from 'next/constants';
import { checkedCluster } from './src/lib/cluster.ts';

// A production build of a custom deployment must say which cluster it is for. Next inlines
// NEXT_PUBLIC_* at build time, so a missing or misspelled name would otherwise become devnet and
// offer the burner wallet on what the operator meant as mainnet (SECURITY.md A3-7).
function nextConfig(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD) {
    checkedCluster({
      NEXT_PUBLIC_SOLANA_CLUSTER: process.env.NEXT_PUBLIC_SOLANA_CLUSTER,
      NEXT_PUBLIC_SOLANA_RPC_URL: process.env.NEXT_PUBLIC_SOLANA_RPC_URL,
      NEXT_PUBLIC_KISS_PROGRAM_ID: process.env.NEXT_PUBLIC_KISS_PROGRAM_ID,
      NEXT_PUBLIC_USDC_MINT: process.env.NEXT_PUBLIC_USDC_MINT,
    });
  }
  return {
    reactStrictMode: true,
    poweredByHeader: false,
    transpilePackages: ['@kiss/sdk', '@kiss/pricing', '@kiss/jupiter'],
    // The Content-Security-Policy, with a per-request nonce, is set in proxy.ts.
    async headers() {
      return [
        {
          source: '/(.*)',
          headers: [
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'Referrer-Policy', value: 'no-referrer' },
            { key: 'X-Frame-Options', value: 'DENY' },
            {
              key: 'Permissions-Policy',
              value: 'camera=(), microphone=(), geolocation=(), payment=()',
            },
          ],
        },
      ];
    },
  };
}

export default nextConfig;
