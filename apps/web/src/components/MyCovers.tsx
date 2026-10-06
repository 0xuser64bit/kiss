'use client';

import {
  ACCOUNT_SIZE,
  type CoverAccount,
  closeCoverIx,
  confirmSignature,
  fetchCovers,
  findKissError,
  proofDeadline,
} from '@kiss/sdk';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey, Transaction } from '@solana/web3.js';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { CLUSTER, DEPLOYMENT, explorerUrl } from '@/lib/config';
import { coverPrice, feedName, phase } from '@/lib/covers';
import { duration, price, short, usdc, utc } from '@/lib/format';
import { useChainNow, usePoll } from '@/lib/hooks';
import { readConnection } from '@/lib/rpc';
import { KissMark } from './Brand';
import { ArrowIcon, ExternalIcon } from './Icons';
import styles from './MyCovers.module.css';
import { PageHead } from './PageHead';

const ORDER = { armed: 0, tripped: 1, expired: 2 } as const;

export function MyCovers() {
  const { publicKey } = useWallet();
  const now = useChainNow();
  const key = publicKey?.toBase58();
  const covers = usePoll(
    publicKey
      ? () => fetchCovers(readConnection, DEPLOYMENT.programId, { buyer: publicKey })
      : null,
    10_000,
    `covers:${key}`,
  );
  const sorted = [...(covers.data ?? [])].sort(
    (a, b) =>
      ORDER[a.cover.status] - ORDER[b.cover.status] || b.cover.windowEnd - a.cover.windowEnd,
  );
  const sum = (status: CoverAccount['status'], pick: (c: CoverAccount) => bigint) =>
    sorted.filter((c) => c.cover.status === status).reduce((s, c) => s + pick(c.cover), 0n);
  const count = (status: CoverAccount['status']) =>
    sorted.filter((c) => c.cover.status === status).length;

  return (
    <div className="frame page">
      <PageHead
        title="My covers"
        lead={`Every cover this wallet bought on ${CLUSTER}, read from chain every 10 seconds. Nothing here is stored by Kiss.`}
      >
        <Lookup />
      </PageHead>

      {!publicKey ? (
        <Empty
          title="Connect the wallet you bought with"
          body={`Its covers on ${CLUSTER} appear here, armed ones first. Any cover can also be opened by its address, above.`}
          action={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.dispatchEvent(new Event('kiss:connect'))}
            >
              Connect wallet
            </button>
          }
        />
      ) : covers.loading && !covers.data ? (
        <div className={`card ${styles.rows}`} aria-busy="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="skeleton" style={{ height: 44 }} />
          ))}
        </div>
      ) : covers.error ? (
        <p className="notice" data-tone="warn">
          <strong>Couldn’t read covers from {CLUSTER}.</strong> {covers.error}
        </p>
      ) : sorted.length === 0 ? (
        <Empty
          title="No covers yet"
          body={`No covers for ${short(key ?? '')} on ${CLUSTER}. A cover takes a minute: pick a trigger, take the best of two signed quotes, buy it in one transaction.`}
          action={
            <Link className="btn btn-primary" href="/cover">
              Get covered
              <ArrowIcon />
            </Link>
          }
        />
      ) : (
        <section className={`card ${styles.blotterCard}`} aria-label="Covers">
          <dl className={styles.totals}>
            <div>
              <dt>
                <span className="status" data-status="armed">
                  Armed
                </span>
              </dt>
              <dd>
                <b className="mono">{usdc(sum('armed', (c) => c.payout))}</b> USDC escrowed for you
                across {count('armed')}
              </dd>
            </div>
            <div>
              <dt>
                <span className="status" data-status="tripped">
                  Tripped
                </span>
              </dt>
              <dd>
                <b className="mono">{usdc(sum('tripped', (c) => c.payout))}</b> USDC paid to you
                across {count('tripped')}
              </dd>
            </div>
            <div>
              <dt>
                <span className="status" data-status="expired">
                  Expired
                </span>
              </dt>
              <dd>
                <b className="mono">{count('expired')}</b> ran their window without a touch
              </dd>
            </div>
          </dl>
          <ReclaimRent
            covers={sorted.filter(
              ({ cover }) => cover.status !== 'armed' && now > proofDeadline(cover),
            )}
            onDone={covers.refresh}
          />
          <CoverTable covers={sorted} now={now} />
        </section>
      )}
    </div>
  );
}

/** Covers that close in one transaction: each close is two accounts, so 20 fit easily. */
const CLOSES_PER_TX = 20;

/**
 * The buyer paid each cover's rent at the fill; once a cover has settled and its proof deadline
 * has passed, closing it sends the rent back (ADR 0017). Its page still opens afterwards, read from
 * its transactions.
 */
function ReclaimRent(props: {
  covers: ReadonlyArray<{ address: PublicKey; cover: CoverAccount }>;
  onDone: () => void;
}) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const rent = usePoll(
    () => connection.getMinimumBalanceForRentExemption(ACCOUNT_SIZE.Cover),
    3_600_000,
    'cover-rent',
  );
  const [state, setState] = useState<{ busy: boolean; note?: ReactNode }>({ busy: false });
  const batch = props.covers.slice(0, CLOSES_PER_TX);
  if (props.covers.length === 0 && !state.note) return null;
  const sol = (n: number) => (rent.data ? ((rent.data * n) / 1e9).toFixed(4) : '…');

  const reclaim = async () => {
    if (!wallet.publicKey || !wallet.sendTransaction) return;
    setState({ busy: true });
    try {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
      const tx = new Transaction({ feePayer: wallet.publicKey, blockhash, lastValidBlockHeight });
      for (const { address } of batch) {
        tx.add(closeCoverIx(DEPLOYMENT.programId, address, wallet.publicKey));
      }
      const signature = await wallet.sendTransaction(tx, connection);
      await confirmSignature(connection, signature, lastValidBlockHeight);
      setState({
        busy: false,
        note: (
          <>
            Reclaimed {sol(batch.length)} SOL from {batch.length} cover
            {batch.length === 1 ? '' : 's'}.{' '}
            <a href={explorerUrl('tx', signature)} target="_blank" rel="noreferrer">
              Transaction <ExternalIcon />
            </a>
          </>
        ),
      });
      props.onDone();
    } catch (e) {
      const message = (e as Error).message ?? String(e);
      const kiss = findKissError((e as { error?: unknown }).error ?? e, [message]);
      setState({
        busy: false,
        note: /reject|declin|denied|cancel/i.test(message)
          ? 'You declined in your wallet. Nothing was sent.'
          : `Not reclaimed: ${kiss?.message ?? message}`,
      });
    }
  };

  return (
    <div className={styles.reclaim}>
      {props.covers.length > 0 ? (
        <p>
          <b className="mono">{props.covers.length}</b> settled cover
          {props.covers.length === 1 ? ' holds' : 's hold'}{' '}
          <b className="mono">{sol(props.covers.length)}</b> SOL of rent you paid.{' '}
          {props.covers.length === 1
            ? 'Closing it sends the rent back; its page still opens, read from its transactions.'
            : 'Closing them sends it back; their pages still open, read from their transactions.'}
        </p>
      ) : null}
      {state.note ? <p className={styles.reclaimNote}>{state.note}</p> : null}
      {props.covers.length > 0 ? (
        <button
          type="button"
          className="btn btn-sm"
          disabled={state.busy || !rent.data}
          onClick={() => void reclaim()}
        >
          {state.busy ? 'Reclaiming…' : `Reclaim ${sol(batch.length)} SOL`}
        </button>
      ) : null}
    </div>
  );
}

function Empty(props: { title: string; body: string; action: ReactNode }) {
  return (
    <div className={`card ${styles.empty}`}>
      <KissMark size={56} className={styles.emptyMark} />
      <h2>{props.title}</h2>
      <p>{props.body}</p>
      {props.action}
    </div>
  );
}

/** Covers as a blotter: status, trigger, time left or outcome, payout and premium. */
export function CoverTable(props: {
  covers: ReadonlyArray<{ address: PublicKey; cover: CoverAccount }>;
  now: number;
}) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling table must be reachable by keyboard (WCAG 2.1.1)
    <section className={styles.scroll} tabIndex={0} aria-label="Covers">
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
    </section>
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
        {/* The link stretches over the whole row, so any part of it opens the cover. */}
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
  const [error, setError] = useState<string | undefined>();
  return (
    <form
      className={styles.lookup}
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = value.trim();
        if (!trimmed) return;
        try {
          // Validate before navigating: otherwise `../` or a typo lands on a confusing page.
          router.push(`/covers/${new PublicKey(trimmed).toBase58()}`);
        } catch {
          setError('That is not a cover address: check it and try again.');
        }
      }}
    >
      <label className="visually-hidden" htmlFor="lookup">
        Cover address
      </label>
      <input
        id="lookup"
        className="input"
        placeholder="Open any cover by its address"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(undefined);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'lookup-error' : undefined}
      />
      <button type="submit" className="btn">
        Open
      </button>
      {error ? (
        <p id="lookup-error" className="notice" data-tone="warn" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
