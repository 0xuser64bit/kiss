// A burner wallet for test clusters: a throwaway keypair kept in this browser's storage, which signs
// without asking. It lets anyone try Kiss on devnet with test money and no extension, and exercises
// the whole buy flow locally. Never offered on mainnet (Providers.tsx).
import {
  BaseSignerWalletAdapter,
  type WalletName,
  WalletReadyState,
} from '@solana/wallet-adapter-base';
import {
  Keypair,
  type PublicKey,
  type Transaction,
  type VersionedTransaction,
} from '@solana/web3.js';

const STORAGE_KEY = 'kiss.dev-wallet';
const ICON =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#17191c"/><path d="M8 11h16M8 16h16M8 21h16" stroke="#ebe8e3" stroke-width="2"/></svg>',
  );

export const DevWalletName = 'Burner wallet (test only)' as WalletName<'Burner wallet (test only)'>;

export class DevWalletAdapter extends BaseSignerWalletAdapter {
  name = DevWalletName;
  url = 'https://github.com';
  icon = ICON;
  supportedTransactionVersions = new Set(['legacy', 0] as const);
  readyState =
    typeof window === 'undefined' ? WalletReadyState.Unsupported : WalletReadyState.Loadable;
  private keypair: Keypair | null = null;
  private busy = false;

  get publicKey(): PublicKey | null {
    return this.keypair?.publicKey ?? null;
  }

  get connecting(): boolean {
    return this.busy;
  }

  async connect(): Promise<void> {
    this.busy = true;
    try {
      let secret: number[] | null = null;
      try {
        secret = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
      } catch {
        secret = null;
      }
      const keypair = secret ? Keypair.fromSecretKey(Uint8Array.from(secret)) : Keypair.generate();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(keypair.secretKey)));
      } catch {
        // Storage can be unavailable; the key then lasts for this page only.
      }
      this.keypair = keypair;
      this.emit('connect', keypair.publicKey);
    } finally {
      this.busy = false;
    }
  }

  async disconnect(): Promise<void> {
    this.keypair = null;
    this.emit('disconnect');
  }

  async signTransaction<T extends Transaction | VersionedTransaction>(transaction: T): Promise<T> {
    if (!this.keypair) throw new Error('not connected');
    if ('version' in transaction) transaction.sign([this.keypair]);
    else transaction.partialSign(this.keypair);
    return transaction;
  }
}
