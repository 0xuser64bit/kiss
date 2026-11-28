'use client';

import { WalletReadyState } from '@solana/wallet-adapter-base';
import { useWallet } from '@solana/wallet-adapter-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CLUSTER, explorerUrl } from '@/lib/config';
import { DevWalletName } from '@/lib/dev-wallet';
import { short, usdc } from '@/lib/format';
import { useUsdcBalance } from '@/lib/hooks';
import { KissMark } from './Brand';
import { CheckIcon, ChevronIcon, CopyIcon, ExternalIcon } from './Icons';
import styles from './WalletButton.module.css';

/** Opens the wallet list; anything can ask for it by dispatching `kiss:connect`. */
export function WalletButton() {
  const { wallets, wallet, publicKey, select, connecting } = useWallet();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string>();
  // Wallets are detected in the browser only; render the list after mount so hydration matches.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    // Two `kiss:connect` events can arrive while the dialog is already open (a button and a
    // ticket, say); showModal() throws on an open dialog.
    const open = () => {
      if (dialog.current && !dialog.current.open) dialog.current.showModal();
    };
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
  // Extension wallets first; the burner last, as the no-install way to try a test cluster.
  const extensions = available.filter((w) => w.adapter.name !== DevWalletName);
  const burner = available.find((w) => w.adapter.name === DevWalletName);

  return (
    <>
      {publicKey ? (
        <AccountMenu />
      ) : (
        <button
          type="button"
          className="btn"
          onClick={() => dialog.current?.showModal()}
          disabled={connecting}
        >
          {connecting ? 'Connecting…' : 'Connect wallet'}
        </button>
      )}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a pointer-only shortcut; Escape closes a modal dialog natively */}
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby="wallet-title"
        onClick={(e) => {
          // A click on the backdrop (the dialog element itself) closes it; Escape already does.
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className={styles.head}>
          <KissMark size={28} className={styles.mark} />
          <div>
            <h2 id="wallet-title">Connect a wallet</h2>
            <p>To buy cover, watch your covers and prove touches.</p>
          </div>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
        </div>
        {!mounted ? null : (
          <>
            {extensions.length > 0 ? (
              <ul className={styles.list}>
                {extensions.map((w) => (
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
                      <img src={w.adapter.icon} alt="" width={28} height={28} />
                      <span className={styles.optionName}>{w.adapter.name}</span>
                      <span className={styles.tag}>
                        {w.readyState === WalletReadyState.Installed ? 'Detected' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.none}>
                No Solana wallet extension was found in this browser. Install Phantom, Solflare or
                Backpack, then reload this page
                {burner ? ', or try Kiss right now with a burner wallet:' : '.'}
              </p>
            )}
            {burner ? (
              <button
                type="button"
                className={`${styles.option} ${styles.burner}`}
                disabled={connecting && wallet?.adapter.name === burner.adapter.name}
                onClick={() => {
                  setError(undefined);
                  select(burner.adapter.name);
                }}
              >
                <img src={burner.adapter.icon} alt="" width={28} height={28} />
                <span className={styles.optionText}>
                  <span className={styles.optionName}>Burner wallet</span>
                  <span className={styles.optionNote}>
                    The fastest way to try {CLUSTER}: no extension, a throwaway key kept in this
                    browser that signs without asking. Test money only.
                  </span>
                </span>
                <span className={`${styles.tag} ${styles.tagAccent}`}>Try it</span>
              </button>
            ) : null}
          </>
        )}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <p className={styles.note}>
          Kiss never asks for a seed phrase, and every transaction appears in your wallet before you
          sign it{burner ? ', except the burner’s' : ''}.
        </p>
      </dialog>
    </>
  );
}

/** The connected wallet: its address, its USDC, and the way out. */
function AccountMenu() {
  const { wallet, publicKey, disconnect } = useWallet();
  const balance = useUsdcBalance(publicKey);
  const menu = useRef<HTMLDetailsElement>(null);
  const [copied, setCopied] = useState(false);

  // Close on a click outside or on Escape.
  useEffect(() => {
    const away = (e: Event) => {
      if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menu.current) menu.current.open = false;
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, []);

  if (!publicKey) return null;
  const address = publicKey.toBase58();
  const close = () => {
    if (menu.current) menu.current.open = false;
  };
  return (
    <details ref={menu} className={styles.account}>
      <summary className={`btn ${styles.summary}`}>
        {wallet?.adapter.icon ? (
          <img src={wallet.adapter.icon} alt="" width={18} height={18} />
        ) : null}
        <span className="mono">{short(publicKey)}</span>
        <span className={styles.chevron}>
          <ChevronIcon />
        </span>
      </summary>
      <div className={styles.menu}>
        <div className={styles.menuHead}>
          <span className="label">{wallet?.adapter.name ?? 'Wallet'}</span>
          <span className={`mono ${styles.address}`}>{address}</span>
          <span className={styles.balance}>
            <b className="mono">{balance.data === undefined ? '…' : usdc(balance.data)}</b> USDC
            {CLUSTER === 'mainnet' ? '' : ` on ${CLUSTER}`}
          </span>
        </div>
        <button
          type="button"
          className={styles.item}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(address);
              setCopied(true);
              setTimeout(() => setCopied(false), 1_500);
            } catch {
              // Clipboard access can be refused; the address is shown above.
            }
          }}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy address'}
        </button>
        <a
          className={styles.item}
          href={explorerUrl('address', address)}
          target="_blank"
          rel="noreferrer"
          onClick={close}
        >
          <ExternalIcon />
          View on the explorer
        </a>
        <Link className={styles.item} href="/covers" onClick={close}>
          <KissMark size={14} />
          My covers
        </Link>
        <button
          type="button"
          className={`${styles.item} ${styles.danger}`}
          onClick={() => {
            close();
            void disconnect();
          }}
        >
          Disconnect
        </button>
      </div>
    </details>
  );
}
