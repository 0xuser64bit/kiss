'use client';

import type { CoverAccount } from '@kiss/sdk';
import { useState } from 'react';
import { COVER_CLUSTER_LABEL } from '@/lib/config';
import { MARKETS, type Market, marketOf } from '@/lib/data';
import { percent, usdc } from '@/lib/format';
import { useChainNow, usePoll } from '@/lib/hooks';
import { loadBook } from '@/lib/rpc';
import styles from './Ledger.module.css';
import { CoverTable } from './MyCovers';
import { PageHead } from './PageHead';
import { Segmented } from './Segmented';

type Status = 'all' | CoverAccount['status'];
type MarketFilter = 'all' | Market;

/** Price bands, as premium ÷ payout: what a cover cost against what it could pay. */
const BANDS: ReadonlyArray<[lo: number, hi: number]> = [
  [0, 0.05],
  [0.05, 0.25],
  [0.25, 0.5],
  [0.5, 0.75],
  [0.75, 1],
];

const priceOf = (c: CoverAccount) => Number(c.premium) / Number(c.payout);

export function Ledger() {
  const now = useChainNow();
  const book = usePoll(loadBook, 15_000, 'book');
  const [status, setStatus] = useState<Status>('all');
  const [market, setMarket] = useState<MarketFilter>('all');

  const covers = [...(book.data?.covers ?? [])].sort(
    (a, b) => b.cover.windowStart - a.cover.windowStart,
  );
  const all = covers.map((c) => c.cover);
  const of = (s: CoverAccount['status']) => all.filter((c) => c.status === s);
  const total = (cs: CoverAccount[], pick: (c: CoverAccount) => bigint) =>
    cs.reduce((s, c) => s + pick(c), 0n);
  const buyers = new Set(all.map((c) => c.buyer.toBase58())).size;
  const settled = all.filter((c) => c.status !== 'armed');
  const shown = covers.filter(
    ({ cover }) =>
      (status === 'all' || cover.status === status) &&
      (market === 'all' || marketOf(cover.feedId) === market),
  );

  return (
    <div className="frame page">
      <PageHead
        title="Ledger"
        lead={`Every cover bought on ${COVER_CLUSTER_LABEL}: its terms, what it cost, and how it ended. Read from chain in your browser every 15 seconds; Kiss keeps no database.`}
      />

      {book.error && !book.data ? (
        <p className="notice" data-tone="warn">
          <strong>Couldn’t read the covers on {COVER_CLUSTER_LABEL}.</strong> {book.error}
        </p>
      ) : null}

      <section className={`card ${styles.totals}`} aria-label="Totals">
        <Stat
          figure={book.data ? String(all.length) : undefined}
          label={`covers, from ${buyers} wallet${buyers === 1 ? '' : 's'}`}
        />
        <Stat
          figure={book.data ? usdc(total(all, (c) => c.payout)) : undefined}
          label="USDC of payouts written"
        />
        <Stat
          figure={book.data ? usdc(total(all, (c) => c.premium)) : undefined}
          label="USDC of premiums paid"
        />
        <Stat
          figure={book.data ? usdc(total(of('tripped'), (c) => c.payout)) : undefined}
          label={`USDC paid to buyers, ${of('tripped').length} touches`}
          tone="paid"
        />
        <Stat
          figure={book.data ? usdc(total(of('armed'), (c) => c.payout)) : undefined}
          label={`USDC escrowed now, ${of('armed').length} armed`}
        />
      </section>

      <section className={`card ${styles.calibration}`} aria-labelledby="calibration-title">
        <div className={styles.calibrationHead}>
          <h2 id="calibration-title" className={styles.title}>
            Priced, then what happened
          </h2>
          <p className={styles.note}>
            A cover’s price is its premium over its payout: what the market said the chance of a
            touch was, plus the makers’ markup. An honest market touches a little less often than it
            charges. {settled.length} covers have settled; small bands are small samples.
          </p>
        </div>
        <table className={styles.bands}>
          <caption className="visually-hidden">Settled covers by price band</caption>
          <thead>
            <tr>
              <th scope="col">Priced at</th>
              <th scope="col">Settled</th>
              <th scope="col">Average price, then share touched</th>
            </tr>
          </thead>
          <tbody>
            {BANDS.map(([lo, hi]) => {
              const band = settled.filter((c) => {
                const p = priceOf(c);
                return p >= lo && (hi === 1 ? p <= hi : p < hi);
              });
              const touched = band.filter((c) => c.status === 'tripped').length;
              const price = band.length
                ? band.reduce((s, c) => s + priceOf(c), 0) / band.length
                : 0;
              const rate = band.length ? touched / band.length : 0;
              return (
                <tr key={lo} data-empty={!band.length || undefined}>
                  <td className="mono">
                    {Math.round(lo * 100)}–{Math.round(hi * 100)}%
                  </td>
                  <td className="mono">{band.length}</td>
                  <td>
                    {band.length ? (
                      <span className={styles.pair}>
                        <Bar value={price} label={`priced ${percent(price)}`} tone="price" />
                        <Bar
                          value={rate}
                          label={`touched ${percent(rate)} (${touched} of ${band.length})`}
                          tone="touched"
                        />
                      </span>
                    ) : (
                      <span className={styles.none}>none settled yet</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className={`card ${styles.list}`} aria-labelledby="all-title">
        <div className={styles.listHead}>
          <h2 id="all-title" className={styles.title}>
            Every cover
          </h2>
          <div className={styles.filters}>
            <Segmented
              name="ledger-status"
              legend="Status"
              value={status}
              options={[
                { value: 'all', label: 'All' },
                { value: 'armed', label: 'Armed' },
                { value: 'tripped', label: 'Tripped' },
                { value: 'expired', label: 'Expired' },
              ]}
              onChange={setStatus}
            />
            <Segmented
              name="ledger-market"
              legend="Market"
              value={market}
              options={[
                { value: 'all', label: 'All' },
                ...MARKETS.map((m) => ({ value: m, label: m })),
              ]}
              onChange={setMarket}
            />
          </div>
        </div>
        {shown.length > 0 ? (
          <div className={styles.flush}>
            <CoverTable covers={shown} now={now} />
          </div>
        ) : (
          <p className="hint">
            {book.data ? 'No covers match.' : `Reading ${COVER_CLUSTER_LABEL}…`}
          </p>
        )}
        <p className="source">
          Newest first. Open a cover for its terms as filled; a tripped one shows the signed Pyth
          price that paid it, and anyone can check it. A cover whose buyer has taken its rent back
          is gone from the chain’s state and from these counts; its page still opens, read from its
          transactions.
        </p>
      </section>
    </div>
  );
}

function Stat(props: { figure: string | undefined; label: string; tone?: 'paid' }) {
  return (
    <div className={styles.stat} data-tone={props.tone}>
      {props.figure === undefined ? (
        <span className="skeleton" style={{ width: 88, height: 30 }} />
      ) : (
        <b className="mono">{props.figure}</b>
      )}
      <span>{props.label}</span>
    </div>
  );
}

function Bar(props: { value: number; label: string; tone: 'price' | 'touched' }) {
  return (
    <span className={styles.bar} data-tone={props.tone}>
      <span className={styles.track} aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.max(0.004, Math.min(1, props.value))})` }} />
      </span>
      <span className="mono">{props.label}</span>
    </span>
  );
}
