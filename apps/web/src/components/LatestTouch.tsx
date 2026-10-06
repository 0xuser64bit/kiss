'use client';

import Link from 'next/link';
import { coverPrice, feedName } from '@/lib/covers';
import { price, usdc, utc } from '@/lib/format';
import { usePoll } from '@/lib/hooks';
import { latestTripped } from '@/lib/rpc';
import { ArrowIcon } from './Icons';
import styles from './LatestTouch.module.css';

/** The newest cover a Pyth price tripped on the cover cluster: the product's claim, one click away. */
export function LatestTouch() {
  const latest = usePoll(latestTripped, 60_000, 'latest-proof');
  // Supplementary content: hide while loading, on error, or when nothing tripped yet. The ticket
  // reserves the action zone's height, so appearing late moves nothing (DESIGN.md).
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
