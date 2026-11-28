'use client';

import Link from 'next/link';
import { coverPrice, feedName } from '@/lib/covers';
import { price, usdc, utc } from '@/lib/format';
import { usePoll } from '@/lib/hooks';
import { latestTripped } from '@/lib/rpc';
import { ArrowIcon } from './Icons';
import styles from './LatestTouch.module.css';

/**
 * The newest cover a Pyth price tripped on the cover cluster: the product's claim, one click away.
 * The ticket keeps the compact pill; the landing page reads it as a ledger line.
 */
export function LatestTouch({ variant = 'pill' }: { variant?: 'pill' | 'line' }) {
  const latest = usePoll(latestTripped, 60_000, 'latest-proof');
  // Supplementary content: hide while loading, on error, or when nothing tripped yet. The ticket
  // reserves the action zone's height, so appearing late moves nothing (DESIGN.md).
  if (!latest.data) return null;
  const { address, cover: c } = latest.data;
  const detail = (
    <>
      Pyth {feedName(c.feedId)} <span className="mono">${price(coverPrice(c, c.tripPrice))}</span>{' '}
      at <span className="mono">{utc(c.tripPublishTime)}</span>, buyer paid{' '}
      <span className={`mono ${styles.paid}`}>{usdc(c.payout)} USDC</span>
    </>
  );
  if (variant === 'line') {
    return (
      <Link href={`/covers/${address.toBase58()}`} className={styles.line}>
        <span className="status" data-status="tripped">
          Paid
        </span>
        <span className={styles.detail}>{detail}</span>
        <ArrowIcon />
      </Link>
    );
  }
  return (
    <Link href={`/covers/${address.toBase58()}`} className={styles.latest}>
      <span className={styles.label}>Latest touch</span>
      <span>{detail}</span>
      <ArrowIcon />
    </Link>
  );
}
