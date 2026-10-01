'use client';

import { fetchCovers } from '@kiss/sdk';
import { useConnection } from '@solana/wallet-adapter-react';
import Link from 'next/link';
import { DEPLOYMENT } from '@/lib/config';
import { coverPrice, feedName } from '@/lib/covers';
import { price, usdc, utc } from '@/lib/format';
import { usePoll } from '@/lib/hooks';
import { ArrowIcon } from './Icons';
import styles from './LatestTouch.module.css';

/** The newest cover a Pyth price tripped on the cover cluster: the product's claim, one click away. */
export function LatestTouch() {
  const { connection } = useConnection();
  const latest = usePoll(
    async () =>
      (await fetchCovers(connection, DEPLOYMENT.programId, { status: 'tripped' })).sort(
        (a, b) => b.cover.tripPublishTime - a.cover.tripPublishTime,
      )[0] ?? null,
    60_000,
    'latest-proof',
  );
  if (!latest.data) return null;
  const { address, cover: c } = latest.data;
  return (
    <Link href={`/covers/${address.toBase58()}`} className={styles.latest}>
      <span className={styles.label}>Latest touch</span>
      <span>
        Pyth {feedName(c.feedId)} <span className="mono">${price(coverPrice(c, c.tripPrice))}</span>
        , {utc(c.tripPublishTime)}, buyer paid{' '}
        <span className={`mono ${styles.paid}`}>{usdc(c.payout)} USDC</span>
      </span>
      <ArrowIcon />
    </Link>
  );
}
