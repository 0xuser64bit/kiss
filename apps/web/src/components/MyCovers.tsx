'use client';

import { type CoverAccount, fetchCovers, proofDeadline } from '@kiss/sdk';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import type { PublicKey } from '@solana/web3.js';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { COVER_CLUSTER_LABEL, DEPLOYMENT } from '@/lib/config';
import { coverPrice, feedName, phase } from '@/lib/covers';
import { duration, price, short, usdc, utc } from '@/lib/format';
import { useChainNow, usePoll } from '@/lib/hooks';
import styles from './MyCovers.module.css';

const ORDER = { armed: 0, tripped: 1, expired: 2 } as const;

export function MyCovers() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const now = useChainNow();
  const key = publicKey?.toBase58();
  const covers = usePoll(
    publicKey ? () => fetchCovers(connection, DEPLOYMENT.programId, { buyer: publicKey }) : null,
    10_000,
    `covers:${key}`,
  );
  const sorted = [...(covers.data ?? [])].sort(
    (a, b) =>
      ORDER[a.cover.status] - ORDER[b.cover.status] || b.cover.windowEnd - a.cover.windowEnd,
  );

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1>My covers</h1>
        <Lookup />
      </div>
      {!publicKey ? (
        <div className={styles.empty}>
          <p>Connect the wallet you bought with to see its covers on {COVER_CLUSTER_LABEL}.</p>
          <button
            type="button"
            className="btn"
            onClick={() => window.dispatchEvent(new Event('kiss:connect'))}
          >
            Connect wallet
          </button>
        </div>
      ) : covers.loading && !covers.data ? (
        <div className={styles.rows} aria-busy="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="skeleton" style={{ height: 44 }} />
          ))}
        </div>
      ) : covers.error ? (
        <p className="notice" data-tone="warn">
          <strong>Couldn’t read covers from {COVER_CLUSTER_LABEL}.</strong> {covers.error}
        </p>
      ) : sorted.length === 0 ? (
        <div className={styles.empty}>
          <p>
            No covers for {short(key ?? '')} yet. A cover starts on the ladder: pick a trigger, get
            two signed offers, buy one.
          </p>
          <Link className="btn btn-primary" href="/cover">
            Open the ladder
          </Link>
        </div>
      ) : (
        <CoverTable covers={sorted} now={now} />
      )}
      <p className="source">
        Covers on {COVER_CLUSTER_LABEL}, read from chain every 10 seconds. Nothing here is stored by
        Kiss.
      </p>
    </div>
  );
}

/** Covers as a blotter: status, trigger, time left or outcome, payout and premium. */
export function CoverTable(props: {
  covers: ReadonlyArray<{ address: PublicKey; cover: CoverAccount }>;
  now: number;
}) {
  return (
    <table className={styles.blotter}>
      <thead>
        <tr>
          <th scope="col">Status</th>
          <th scope="col">Cover</th>
          <th scope="col">Window</th>
          <th scope="col" className={styles.num}>
            Payout
          </th>
          <th scope="col" className={styles.num}>
            Premium
          </th>
        </tr>
      </thead>
      <tbody>
        {props.covers.map(({ address, cover }) => (
          <Row key={address.toBase58()} address={address} cover={cover} now={props.now} />
        ))}
      </tbody>
    </table>
  );
}

function Row({ address, cover: c, now }: { address: PublicKey; cover: CoverAccount; now: number }) {
  const stage = phase(c, now);
  const when =
    stage === 'pending' || stage === 'open'
      ? `${duration(c.windowEnd - now)} left`
      : stage === 'grace'
        ? `in grace, ${duration(proofDeadline(c) - now)}`
        : stage === 'settleable'
          ? 'awaiting settlement'
          : stage === 'tripped'
            ? `touched ${utc(c.tripPublishTime)}`
            : `ended ${utc(c.windowEnd)}`;
  return (
    <tr>
      <td>
        <span className="status" data-status={c.status}>
          {c.status}
        </span>
      </td>
      <td>
        <Link href={`/covers/${address.toBase58()}`} className={styles.cover}>
          {feedName(c.feedId)} {c.direction === 'down' ? '≤' : '≥'}{' '}
          <span className="mono">${price(coverPrice(c, c.barrier))}</span>
        </Link>
      </td>
      <td className={styles.when}>{when}</td>
      <td className={`${styles.num} mono`}>{usdc(c.payout)}</td>
      <td className={`${styles.num} mono`}>{usdc(c.premium)}</td>
    </tr>
  );
}

function Lookup() {
  const router = useRouter();
  const [value, setValue] = useState('');
  return (
    <form
      className={styles.lookup}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) router.push(`/covers/${value.trim()}`);
      }}
    >
      <label className="visually-hidden" htmlFor="lookup">
        Cover address
      </label>
      <input
        id="lookup"
        className="input"
        placeholder="Look up any cover by address"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button type="submit" className="btn">
        Open
      </button>
    </form>
  );
}
