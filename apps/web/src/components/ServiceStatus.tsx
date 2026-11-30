'use client';

// One honest line about whether Kiss can sell right now. The landing page and the ticket read the
// same pure state, so a visitor never sees "live" beside a checkout that cannot quote.
import Link from 'next/link';
import { type Availability, buyingAvailability } from '@/lib/availability';
import { MAKER_URLS } from '@/lib/config';
import { loadMakerHealth } from '@/lib/data';
import { usePoll } from '@/lib/hooks';
import styles from './ServiceStatus.module.css';

export function ServiceStatus({
  availability,
  compact = false,
}: {
  availability: Availability;
  compact?: boolean;
}) {
  return (
    <div
      className={styles.strip}
      data-level={availability.level}
      data-compact={compact || undefined}
    >
      <span className={styles.dot} aria-hidden="true" />
      <div className={styles.copy}>
        <span className={styles.label}>{availability.label}</span>
        <span className={styles.detail}>{availability.detail}</span>
      </div>
      {!compact ? (
        <Link className={styles.link} href="/makers">
          Makers
        </Link>
      ) : null}
    </div>
  );
}

/** The landing page's version: it only needs maker health, not the whole ticket state. */
export function LiveServiceStatus({ compact = false }: { compact?: boolean }) {
  const health = usePoll(() => loadMakerHealth(MAKER_URLS), 15_000, 'landing-makers');
  const availability = buyingAvailability(health.data, 'ready', health.loading);
  return <ServiceStatus availability={availability} compact={compact} />;
}
