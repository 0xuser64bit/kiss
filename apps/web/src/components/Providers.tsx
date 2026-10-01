'use client';

import type { Adapter } from '@solana/wallet-adapter-base';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { type ReactNode, useMemo } from 'react';
import { CLUSTER, RPC_URL, WS_URL } from '@/lib/config';
import { DevWalletAdapter } from '@/lib/dev-wallet';

/**
 * Wallets arrive through Wallet Standard (Phantom, Solflare, Backpack); none is bundled. Test
 * clusters also offer the burner wallet, never mainnet.
 */
export function Providers({ children }: { children: ReactNode }) {
  const wallets = useMemo<Adapter[]>(
    () => (CLUSTER === 'mainnet' ? [] : [new DevWalletAdapter()]),
    [],
  );
  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: 'confirmed', wsEndpoint: WS_URL }}>
      <WalletProvider
        wallets={wallets}
        autoConnect
        localStorageKey="kiss.wallet"
        onError={(error) =>
          window.dispatchEvent(
            new CustomEvent('kiss:wallet-error', {
              detail: error.message || 'The wallet refused to connect.',
            }),
          )
        }
      >
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
