'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CLUSTER } from '@/lib/config';
import { Wordmark } from './Brand';
import styles from './Header.module.css';
import { WalletButton } from './WalletButton';

const NAV = [
  { href: '/cover', label: 'Get covered', match: (p: string) => p === '/cover' },
  { href: '/risk', label: 'Risk report', match: (p: string) => p.startsWith('/risk') },
  { href: '/covers', label: 'My covers', match: (p: string) => p.startsWith('/covers') },
  { href: '/makers', label: 'Makers', match: (p: string) => p.startsWith('/makers') },
  { href: '/ledger', label: 'Ledger', match: (p: string) => p.startsWith('/ledger') },
  { href: '/how', label: 'How it works', match: (p: string) => p.startsWith('/how') },
];

export function Header() {
  const path = usePathname();
  return (
    <header className={styles.header}>
      <div className={`frame ${styles.inner}`}>
        <Link href="/" className={styles.brand} aria-label="Kiss, home">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className={styles.nav}>
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.match(path) ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className={styles.right}>
          <span
            className={`pill ${styles.cluster}`}
            data-cluster={CLUSTER}
            title="Covers run on this cluster; positions and prices are read from mainnet"
          >
            <span className={styles.clusterDot} aria-hidden="true" />
            {CLUSTER}
          </span>
          <WalletButton />
        </div>
      </div>
    </header>
  );
}

/** One line above the header on test clusters: what is real here and what isn't. */
export function ClusterBanner() {
  if (CLUSTER === 'mainnet') return null;
  return (
    <aside className={styles.banner} aria-label="Network">
      <p className="frame">
        <b>Live on {CLUSTER}.</b> Covers settle in test USDC, so nothing here costs real money.
        Prices and positions are real, read from mainnet.
      </p>
    </aside>
  );
}
