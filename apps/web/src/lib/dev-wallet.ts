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
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#202026"/><g transform="translate(1.39 5.35) scale(0.2968) rotate(-32 50 36.6)"><path fill="#f4f1ed" fill-rule="evenodd" d="M50 18.2C53.1 13.6 57.4 10 63 10C73.72 10 87.3 29.58 97.24 34.64C97.78 34.91 97.59 35.41 97.17 35.84C86.39 46.85 74.38 63.2 50 63.2C25.63 63.2 13.61 46.85 2.83 35.84C2.41 35.41 2.22 34.91 2.76 34.64C12.7 29.58 26.28 10 37 10C42.6 10 46.9 13.6 50 18.2ZM6.2 34.3C20 29.6 41 30.2 50 34C59 30.2 80 29.6 93.8 34.3C80 37.8 63 41 50 41C37 41 20 37.8 6.2 34.3Z"/><path fill="#000" fill-opacity=".12" d="M2.43 35.18C2.4 34.97 2.49 34.78 2.76 34.64C12.7 29.58 26.28 10 37 10C42.6 10 46.9 13.6 50 18.2C53.1 13.6 57.4 10 63 10C73.72 10 87.3 29.58 97.24 34.64C97.51 34.78 97.6 34.97 97.57 35.18L93.8 34.3C80 29.6 59 30.2 50 34C41 30.2 20 29.6 6.2 34.3Z"/></g></svg>',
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
