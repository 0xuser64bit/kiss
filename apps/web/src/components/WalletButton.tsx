'use client';

import { WalletReadyState } from '@solana/wallet-adapter-base';
import { useWallet } from '@solana/wallet-adapter-react';
import { useEffect, useRef, useState } from 'react';
import { CLUSTER } from '@/lib/config';
import { DevWalletName } from '@/lib/dev-wallet';
import { short } from '@/lib/format';
import styles from './WalletButton.module.css';

/** Opens the wallet list; anything can ask for it by dispatching `kiss:connect`. */
export function WalletButton() {
  const { wallets, wallet, publicKey, select, disconnect, connecting } = useWallet();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string>();
  // Wallets are detected in the browser only; render the list after mount so hydration matches.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const open = () => dialog.current?.showModal();
    const failed = (e: Event) => setError((e as CustomEvent<string>).detail);
    window.addEventListener('kiss:connect', open);
    window.addEventListener('kiss:wallet-error', failed);
    return () => {
      window.removeEventListener('kiss:connect', open);
      window.removeEventListener('kiss:wallet-error', failed);
    };
  }, []);

  // The provider connects a selected wallet itself (autoConnect); close once it has.
  useEffect(() => {
    if (publicKey) {
      setError(undefined);
      dialog.current?.close();
    }
  }, [publicKey]);

  const available = !mounted
    ? []
    : wallets.filter(
        (w) =>
          w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
      );

  if (publicKey) {
    return (
      <div className={styles.connected}>
        <span className={styles.address} title={publicKey.toBase58()}>
          {wallet?.adapter.icon ? (
            <img src={wallet.adapter.icon} alt="" width={16} height={16} />
          ) : null}
          <span className="mono">{short(publicKey)}</span>
        </span>
        <button type="button" className="btn btn-quiet" onClick={() => void disconnect()}>
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        className="btn"
        onClick={() => dialog.current?.showModal()}
        disabled={connecting}
      >
        {connecting ? 'Connecting…' : 'Connect wallet'}
      </button>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="wallet-title">
        <div className={styles.head}>
          <h2 id="wallet-title">Connect a wallet</h2>
          <button type="button" className="btn btn-quiet" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        {!mounted ? null : available.length === 0 ? (
          <p className={styles.empty}>
            No Solana wallet was found in this browser. Install Phantom, Solflare or Backpack, then
            reload this page.
          </p>
        ) : (
          <ul className={styles.list}>
            {available.map((w) => (
              <li key={w.adapter.name}>
                <button
                  type="button"
                  className={styles.option}
                  disabled={connecting && wallet?.adapter.name === w.adapter.name}
                  onClick={() => {
                    setError(undefined);
                    select(w.adapter.name);
                  }}
                >
                  <img src={w.adapter.icon} alt="" width={24} height={24} />
                  <span>{w.adapter.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <p className={styles.note}>
          Kiss never asks for a seed phrase. Every transaction is shown in your wallet before you
          sign
          {available.some((w) => w.adapter.name === DevWalletName)
            ? `, except the burner's: a throwaway key kept in this browser for test money on ${CLUSTER}, which signs without asking`
            : ''}
          .
        </p>
      </dialog>
    </>
  );
}
