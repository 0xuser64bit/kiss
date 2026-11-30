'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { KissMark } from '@/components/Brand';
import { ArrowIcon } from '@/components/Icons';
import styles from '@/components/RiskReport.module.css';
import { Watchlist } from '@/components/Watchlist';

export default function RiskIndex() {
  const router = useRouter();
  const [wallet, setWallet] = useState('');
  return (
    <div className="frame page">
      <header className={styles.head}>
        <div>
          <p className="label">Risk report · mainnet positions</p>
          <h1 className={styles.title}>How close is your book to liquidation?</h1>
          <p className="source">
            Any Solana wallet, read-only. Kiss shows the distance to liquidation and the modelled
            chance of a touch — free, before anything is bought.
          </p>
        </div>
      </header>
      <section className={`card ${styles.body}`}>
        <KissMark size={56} />
        <h2>Open a wallet’s risk report</h2>
        <p>Jupiter and Phoenix Perps positions on mainnet. No wallet connection needed.</p>
        <form
          className={styles.lookup}
          onSubmit={(e) => {
            e.preventDefault();
            const value = wallet.trim();
            if (value) router.push(`/risk/${encodeURIComponent(value)}`);
          }}
        >
          <label className="visually-hidden" htmlFor="risk-wallet">
            Wallet address
          </label>
          <input
            id="risk-wallet"
            className="input"
            placeholder="Solana wallet address"
            value={wallet}
            onChange={(e) => setWallet(e.target.value.trim())}
          />
          <button className="btn btn-primary" type="submit" disabled={!wallet}>
            See the risk
            <ArrowIcon />
          </button>
        </form>
      </section>
      <Watchlist />
    </div>
  );
}
