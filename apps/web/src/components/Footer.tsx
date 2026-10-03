import Link from 'next/link';
import { COVER_CLUSTER_LABEL, DEPLOYMENT, explorerUrl } from '@/lib/config';
import { short } from '@/lib/format';
import { Wordmark } from './Brand';
import styles from './Footer.module.css';

export function Footer() {
  const program = DEPLOYMENT.programId.toBase58();
  return (
    <footer className={styles.footer}>
      <div className={`frame ${styles.inner}`}>
        <div className={styles.about}>
          <Wordmark />
          <p>
            Liquidation cover for Solana perps. Fully collateralized, quoted by competing makers,
            resolved by a signed Pyth price that anyone can post.
          </p>
        </div>
        <nav aria-label="Product" className={styles.col}>
          <h2>Product</h2>
          <Link href="/cover">Get covered</Link>
          <Link href="/covers">My covers</Link>
          <Link href="/makers">Makers and the vault</Link>
          <Link href="/how">How it works</Link>
        </nav>
        <div className={styles.col}>
          <h2>Verify</h2>
          <a href={explorerUrl('address', program)} target="_blank" rel="noreferrer">
            Program <span className="mono">{short(program)}</span>
          </a>
          <Link href="/makers">Solvency, live from chain</Link>
          <Link href="/ledger">Every cover, priced and settled</Link>
          <Link href="/how#check">Prove a touch yourself</Link>
        </div>
        <div className={styles.col}>
          <h2>Data</h2>
          <p>Covers on {COVER_CLUSTER_LABEL}, in test USDC</p>
          <p>Prices from Pyth</p>
          <p>Positions from Jupiter Perps, mainnet</p>
        </div>
      </div>
      <div className="frame">
        <div className={styles.base}>
          <p>Cover, not insurance: a fully collateralized binary contract.</p>
          <p>Built for the Solana Perps and Prediction Markets hackathon.</p>
        </div>
      </div>
    </footer>
  );
}
