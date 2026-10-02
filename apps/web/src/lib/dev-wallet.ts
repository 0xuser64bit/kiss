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
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#202026"/><g fill="#f4f1ed" transform="translate(1.5 6.89) scale(.2943) rotate(-32 50 32.5)"><path d="M2 31C10 21 17 7 30 7C40 7 45 13 50 17C55 13 60 7 70 7C83 7 90 21 98 31C85 31 67 24.5 50 28.5C33 24.5 15 31 2 31Z"/><path d="M5 36C20 36.5 35 40 50 40C65 40 80 36.5 95 36C87 50 71 59 50 59C29 59 13 50 5 36Z"/></g></svg>',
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
