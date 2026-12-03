'use client';

// A public, read-only risk report for any wallet. It is the free product: the number first, the
// cover second. Every figure is a mainnet position, a live Pyth price, or the stated model.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CLUSTER, READOUT_SIGMA } from '@/lib/config';
import { loadPositions, loadPrices, type Position } from '@/lib/data';
import { percent, price, short } from '@/lib/format';
import { usePoll } from '@/lib/hooks';
import { coverQuery, type RiskRow, riskRows, riskShareText } from '@/lib/risk';
import { KissMark } from './Brand';
import { ArrowIcon, CopyIcon } from './Icons';
import styles from './RiskReport.module.css';
import { LiveServiceStatus } from './ServiceStatus';
import { Watchlist } from './Watchlist';

const VENUE = { jupiter: 'Jupiter Perps', phoenix: 'Phoenix Perps' } as const;

export function RiskReport({ wallet }: { wallet: string }) {
  const router = useRouter();
  const [lookup, setLookup] = useState('');
  const [copied, setCopied] = useState(false);
  const positions = usePoll(() => loadPositions(wallet), 30_000, `risk:${wallet}`);
  const prices = usePoll(loadPrices, 2_000, 'risk-prices');
  const spots = {
    SOL: prices.data?.SOL?.price,
    ETH: prices.data?.ETH?.price,
    BTC: prices.data?.BTC?.price,
  };
  const rows = riskRows(
    (positions.data?.positions ?? []) as Position[],
    spots,
    // Each market's stated readout sigma, the same one the ticket shows.
    READOUT_SIGMA,
  );
  const main = rows.find((r) => r.closest) ?? rows[0];
  const share = main ? riskShareText(wallet, main) : '';

  return (
    <div className="frame page">
      <header className={styles.head}>
        <div>
          <p className="label">Risk report · mainnet positions</p>
          {main ? (
            <h1 className={styles.title}>
              {main.crossed ? (
                <>
                  {short(wallet, 6)} is <span className={styles.distance}>already past</span>{' '}
                  liquidation.
                </>
              ) : (
                <>
                  {short(wallet, 6)} is{' '}
                  <span className={styles.distance}>{percent(main.distancePct)}</span> from
                  liquidation.
                </>
              )}
            </h1>
          ) : (
            <h1 className={styles.title}>No open perps positions for {short(wallet, 6)}.</h1>
          )}
          <p className="source">
            Read-only from Jupiter and Phoenix Perps. Cover prices are quotes from makers on{' '}
            {CLUSTER}. The chance is a model, not a forecast.
          </p>
        </div>
        <form
          className={styles.lookup}
          onSubmit={(e) => {
            e.preventDefault();
            try {
              router.push(`/risk/${encodeURIComponent(lookup.trim())}`);
            } catch {
              setLookup('');
            }
          }}
        >
          <label className="visually-hidden" htmlFor="risk-wallet">
            Another wallet
          </label>
          <input
            id="risk-wallet"
            className="input"
            placeholder="Wallet address"
            value={lookup}
            onChange={(e) => setLookup(e.target.value.trim())}
          />
          <button className="btn btn-sm" type="submit" disabled={!lookup}>
            Look up
          </button>
        </form>
      </header>

      <LiveServiceStatus compact />

      {positions.loading && !positions.data ? (
        <section className={`card ${styles.body}`} aria-busy="true">
          <span className="skeleton" style={{ height: 96 }} />
          <span className="skeleton" style={{ height: 48 }} />
        </section>
      ) : positions.error ? (
        <p className="notice" data-tone="warn" role="alert">
          <strong>Couldn’t read positions.</strong> {positions.error}
        </p>
      ) : main === undefined ? (
        <section className={`card ${styles.body}`}>
          <KissMark size={56} />
          <h2>No coverable positions yet</h2>
          <p>
            This wallet has no open Jupiter or Phoenix Perps position with a liquidation price in
            range. You can still set any trigger yourself.
          </p>
          <a className="btn btn-primary" href="/cover">
            Set a trigger
            <ArrowIcon />
          </a>
        </section>
      ) : (
        <>
          <section className={`card ${styles.hero}`} aria-label="Closest position">
            <div className={styles.figure}>
              <span className={styles.figureLabel}>Closest to liquidation</span>
              <b className={`mono ${styles.figureNumber}`}>{percent(main.distancePct)}</b>
              <span className={styles.figureNote}>
                {main.market} {main.side} · liquidation ${price(main.liquidation)} · trigger $
                {price(main.trigger)}
              </span>
            </div>
            <div className={styles.figure}>
              <span className={styles.figureLabel}>Model chance in 24 h</span>
              <b className={`mono ${styles.figureNumber}`}>{percent(main.chances['24 h'])}</b>
              <span className={styles.figureNote}>
                σ {Math.round(READOUT_SIGMA[main.market] * 100)}%, no drift; Pyth touches the
                trigger, not the venue’s own oracle
              </span>
            </div>
          </section>

          <section className={`card ${styles.tableCard}`} aria-labelledby="positions-title">
            <div className={styles.tableHead}>
              <h2 id="positions-title">Every coverable position</h2>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(
                    `${window.location.origin}/risk/${wallet}\n${share}`,
                  );
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1_600);
                }}
              >
                <CopyIcon />
                {copied ? 'Copied' : 'Share this risk'}
              </button>
            </div>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard access to a scrolling table */}
            <div className={styles.scroll} tabIndex={0}>
              <table className={styles.table}>
                <caption className="visually-hidden">
                  Open perp positions, their liquidation prices and modelled touch chances
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Position</th>
                    <th scope="col">Liquidation</th>
                    <th scope="col">Kiss trigger</th>
                    <th scope="col" className={styles.num}>
                      Distance
                    </th>
                    <th scope="col" className={styles.num}>
                      24 h chance
                    </th>
                    <th scope="col" className={styles.num}>
                      7 d chance
                    </th>
                    <th scope="col" aria-label="Cover" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <Row key={`${row.venue}:${row.address}`} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
            <p className="source">
              Positions: mainnet, read-only. Chance: exact first-passage model, no drift, at the
              stated σ. Trigger: 0.5% before the venue’s liquidation price. A Pyth touch is not the
              same event as a venue liquidation.
            </p>
          </section>
        </>
      )}
      <Watchlist current={wallet} />
    </div>
  );
}

function Row({ row }: { row: RiskRow }) {
  return (
    <tr data-closest={row.closest || undefined}>
      <th scope="row">
        <span>
          {row.market} {row.side}
          {row.crossed ? <em className={styles.past}>past liquidation</em> : null}
        </span>
        <span className="source">{VENUE[row.venue as keyof typeof VENUE] ?? row.venue}</span>
      </th>
      <td className="mono">${price(row.liquidation)}</td>
      <td className="mono">${price(row.trigger)}</td>
      <td className={`mono ${styles.num}`}>{percent(row.distancePct)}</td>
      <td className={`mono ${styles.num}`}>{percent(row.chances['24 h'])}</td>
      <td className={`mono ${styles.num}`}>{percent(row.chances['7 d'])}</td>
      <td className={styles.num}>
        <a className="btn btn-sm" href={`/cover?${coverQuery(row)}`}>
          Cover
        </a>
      </td>
    </tr>
  );
}
