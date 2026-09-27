'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CLUSTER, COVER_CLUSTER_LABEL } from '@/lib/config';
import styles from './Header.module.css';
import { WalletButton } from './WalletButton';

const NAV = [
  { href: '/', label: 'Cover' },
  { href: '/covers', label: 'My covers' },
  { href: '/makers', label: 'Makers' },
  { href: '/how', label: 'How it works' },
];

export function Header() {
  const path = usePathname();
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href="/" className={styles.mark} aria-label="Kiss, home">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M2 6h16M2 10h16M2 14h16" stroke="currentColor" strokeWidth="1.5" />
            <path d="M2 10h16" stroke="var(--accent)" strokeWidth="2" />
          </svg>
          <span>kiss</span>
        </Link>
        <nav aria-label="Main" className={styles.nav}>
          {NAV.map((item) => {
            const active = item.href === '/' ? path === '/' : path.startsWith(item.href);
            return (
              <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined}>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className={styles.right}>
          <span
            className={styles.cluster}
            title="Covers run on this cluster; positions are read from mainnet"
          >
            covers <b>{COVER_CLUSTER_LABEL}</b>
            <span aria-hidden="true"> · </span>
            positions <b>mainnet</b>
          </span>
          <WalletButton />
        </div>
      </div>
      {CLUSTER !== 'mainnet' ? (
        <p className={styles.disclosure}>
          Covers here settle in test USDC on {COVER_CLUSTER_LABEL}, not real money. Positions and
          prices are real.
        </p>
      ) : null}
    </header>
  );
}
