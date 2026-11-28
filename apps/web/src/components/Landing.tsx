'use client';

// The landing page's live parts: the risk ladder, the latest real payout and the vault.
// Every number here comes from Pyth, from chain, or from the model, and says which.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CLUSTER, DEPLOYMENT, explorerUrl, READOUT_SIGMA } from '@/lib/config';
import { coverPrice, feedName, findProof } from '@/lib/covers';
import { loadPrices, MARKETS, type Market } from '@/lib/data';
import { confidence, distance, percent, price, short, usdc, utc } from '@/lib/format';
import { readableError, usePoll } from '@/lib/hooks';
import {
  confidencePercent,
  coverTermsFor,
  formatConfidencePercent,
  ladderLevels,
  premiumForChance,
  vaultRelation,
} from '@/lib/landing';
import { latestTripped, loadBook, readConnection } from '@/lib/rpc';
import { WINDOWS, type WindowKey } from '@/lib/terms';
import { KissMark } from './Brand';
import { ArrowIcon, CheckIcon, ExternalIcon } from './Icons';
import styles from './Landing.module.css';
import { Segmented } from './Segmented';

const LEVERAGE = ['3', '5', '10', '20'] as const;
// The hero reads out the windows a position is held over; the ticket also offers 10 minutes.
const HERO_WINDOWS = ['1 h', '24 h', '3 d', '7 d'] as const satisfies readonly WindowKey[];
const clock = (unix: number) => utc(unix).slice(0, 8);

export function RiskInstrument() {
  const prices = usePoll(loadPrices, 2_000, 'prices');
  const [market, setMarket] = useState<Market>('SOL');
  const [side, setSide] = useState<'long' | 'short'>('long');
  const [leverage, setLeverage] = useState<(typeof LEVERAGE)[number]>('10');
  const [windowKey, setWindowKey] = useState<WindowKey>('24 h');

  const spot = prices.data?.[market];
  const sigma = READOUT_SIGMA[market];
  const failed = Boolean(prices.error);
  const empty = prices.data !== undefined && !spot && !failed;
  const stale = Boolean(spot && failed);
  const loading = prices.loading && !spot && !failed;
  const liveState = failed ? (spot ? 'stale' : 'error') : empty ? 'empty' : 'live';
  const terms = spot ? coverTermsFor(spot.price, Number(leverage), side) : undefined;
  const levels =
    spot && terms
      ? ladderLevels(
          spot.price,
          terms.trigger,
          terms.liquidation,
          terms.direction,
          sigma,
          WINDOWS[windowKey],
        )
      : [];
  const trigger = levels.find((row) => row.kind === 'trigger');
  const chance = trigger?.chance;
  const premium = chance === undefined ? 0n : premiumForChance(chance);
  const query = new URLSearchParams({
    market,
    side: side === 'long' ? 'down' : 'up',
    window: windowKey.replace(' ', ''),
    payout: '100',
    ...(terms && !stale ? { trigger: terms.trigger.toFixed(2) } : {}),
  });
  const caption = spot
    ? `${market} at $${price(spot.price)}. A ${leverage}x ${side} liquidates near $${price(
        terms?.liquidation ?? 0,
      )}; the trigger is $${price(terms?.trigger ?? 0)}, 0.5% before it. Modelled chance of touching each level in the next ${windowKey}, sigma ${Math.round(sigma * 100)}%, no drift.`
    : `${market} risk ladder loading.`;

  return (
    <section className={`card ${styles.instrument}`} aria-label="Live liquidation risk">
      <div className={styles.instrumentHead}>
        <Segmented
          name="hero-market"
          legend="Market"
          value={market}
          options={MARKETS.map((m) => ({ value: m, label: `${m}/USD` }))}
          onChange={setMarket}
        />
        <span className={styles.live} data-state={liveState}>
          <span className="live-dot" aria-hidden="true" />
          {liveState === 'live'
            ? 'Pyth, live'
            : liveState === 'stale'
              ? 'Pyth, delayed'
              : liveState === 'empty'
                ? `No ${market} price`
                : 'Pyth unavailable'}
          {spot ? (
            <time dateTime={new Date(spot.publishTime * 1000).toISOString()}>
              {utc(spot.publishTime)}
            </time>
          ) : null}
        </span>
      </div>

      <div className={styles.controls}>
        <Segmented
          name="hero-side"
          legend="Position"
          showLegend
          value={side}
          options={[
            { value: 'long', label: 'Long' },
            { value: 'short', label: 'Short' },
          ]}
          onChange={setSide}
        />
        <Segmented
          name="hero-leverage"
          legend="Leverage"
          showLegend
          value={leverage}
          options={LEVERAGE.map((l) => ({ value: l, label: `${l}x` }))}
          onChange={setLeverage}
        />
        <Segmented
          name="hero-window"
          legend="Window"
          showLegend
          value={windowKey}
          options={HERO_WINDOWS.map((w) => ({ value: w, label: w }))}
          onChange={setWindowKey}
        />
      </div>

      <div className={styles.desk}>
        <div className={styles.ladderPane}>
          {stale ? (
            <p className="notice" data-tone="warn">
              <strong>Showing Pyth’s last successful update.</strong> The latest refresh failed; it
              retries shortly. The quote link will read a fresh trigger.
            </p>
          ) : null}
          {spot && levels.length > 0 ? (
            <>
              <table className={styles.ladder}>
                <caption className="visually-hidden">{caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{market}/USD</th>
                    <th scope="col">Chance · {windowKey}</th>
                  </tr>
                </thead>
                <tbody>
                  {levels.map((row) => {
                    const isSpot = row.kind === 'spot';
                    const isTrigger = row.kind === 'trigger';
                    const isLiquidation = row.kind === 'liquidation';
                    return (
                      <tr
                        key={`${row.kind}-${row.price}`}
                        data-kind={row.kind}
                        data-trigger={isTrigger || undefined}
                      >
                        <th scope="row">
                          <span className={`mono ${styles.levelPrice}`}>${price(row.price)}</span>
                          {isSpot ? (
                            <span className={styles.levelTag}>
                              <span className="live-dot" aria-hidden="true" /> Spot ±{' '}
                              {confidence(spot.conf)}
                            </span>
                          ) : null}
                          {isTrigger ? (
                            <span className={styles.triggerTag}>
                              <KissMark size={13} /> Trigger
                              <em>{distance(spot.price, row.price)}</em>
                            </span>
                          ) : null}
                          {isLiquidation ? (
                            <span className={styles.levelTag}>
                              Liquidation
                              <em>{distance(spot.price, row.price)}</em>
                            </span>
                          ) : null}
                          {row.kind === 'level' ? (
                            <span className={styles.levelTag}>
                              <em>{distance(spot.price, row.price)}</em>
                            </span>
                          ) : null}
                        </th>
                        <td>
                          {isSpot ? <span className={styles.now}>now</span> : null}
                          {isLiquidation ? <span className={styles.venue}>venue</span> : null}
                          {row.chance !== undefined ? (
                            <span className={styles.touch}>
                              <span className={styles.track}>
                                <span
                                  className={styles.bar}
                                  style={{ ['--p' as string]: String(Math.min(1, row.chance)) }}
                                />
                              </span>
                              <span className={`mono ${styles.pct}`}>{percent(row.chance)}</span>
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="source">
                Rungs at 25, 50 and 75% of the trigger’s distance. Each chance is the model’s, for
                this window.
              </p>
            </>
          ) : loading ? (
            <div className={styles.ladderSkeleton} aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i}>
                  <span className="skeleton" style={{ width: 64, height: 10 }} />
                  <span
                    className="skeleton"
                    style={{ width: `${24 + ((i * 31) % 64)}%`, height: 4 }}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className={styles.ladderMessage}>
              <p className="notice" data-tone={failed ? 'warn' : undefined}>
                <strong>
                  {failed ? 'Couldn’t read the live price.' : `No ${market}/USD price yet.`}
                </strong>{' '}
                {failed
                  ? prices.error
                  : 'The price service returned no price for this market. It retries shortly.'}
              </p>
            </div>
          )}
        </div>

        <aside className={styles.readout} aria-label="The model's readout">
          <p className={styles.chance}>{chance === undefined ? '—' : percent(chance)}</p>
          <p className={styles.sentence}>
            chance {market} touches{' '}
            <span className="mono">{terms ? `$${price(terms.trigger)}` : '—'}</span> in the next{' '}
            {windowKey}
          </p>
          <span className={styles.meter} aria-hidden="true">
            <span style={{ transform: `scaleX(${Math.max(0.006, Math.min(1, chance ?? 0))})` }} />
          </span>
          <p className={`source ${styles.buffer}`}>
            {terms && spot ? (
              stale ? (
                'Showing the last successful price; the latest refresh failed.'
              ) : (
                <>
                  A new {leverage}x {side} liquidates near ${price(terms.liquidation)} (
                  {distance(spot.price, terms.liquidation)}); the trigger sits 0.5% before it.
                </>
              )
            ) : failed ? (
              'The live price is unavailable.'
            ) : empty ? (
              `No ${market}/USD price is available.`
            ) : (
              'Waiting for the live price.'
            )}
          </p>
          <div className={styles.quote}>
            <p>
              Cover <b className="mono">100</b> USDC for about{' '}
              <b className="mono">{chance === undefined ? '—' : usdc(premium)}</b> USDC
            </p>
            <Link className="btn btn-primary" href={`/cover?${query}`}>
              Get real quotes
              <ArrowIcon />
            </Link>
          </div>
        </aside>
      </div>

      <p className={`source ${styles.model}`}>
        Model: σ {Math.round(sigma * 100)}%, no drift, the makers’ default markup. Not a forecast;
        makers’ signed quotes are the real prices.
      </p>
    </section>
  );
}

/** The newest cover a Pyth price tripped on the cover cluster, and the transaction that paid it. */
export function LiveProof() {
  const latest = usePoll(
    async () => {
      const newest = await latestTripped();
      if (!newest) return null;
      let proof: Awaited<ReturnType<typeof findProof>> = null;
      let proofError: string | undefined;
      try {
        proof = await findProof(readConnection, DEPLOYMENT.programId, newest.address, newest.cover);
      } catch (error) {
        proofError = readableError(error);
      }
      return { ...newest, proof, proofError };
    },
    120_000,
    'landing-proof',
  );
  const receipt = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  // The checks stamp on only once, when the receipt reaches the reading position. The motion is
  // decoration; reduced motion gets the completed receipt immediately.
  useEffect(() => {
    const node = receipt.current;
    if (!node || ready) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setReady(true);
        observer.disconnect();
      },
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ready]);

  if (latest.data === undefined) {
    if (latest.error) {
      return (
        <div className={styles.proofCard}>
          <p className="notice" data-tone="warn">
            <strong>Couldn’t read the latest proof on {CLUSTER}.</strong> {latest.error}
          </p>
        </div>
      );
    }
    if (latest.loading) {
      return (
        <div
          className={styles.proofCard}
          ref={receipt}
          data-ready={ready || undefined}
          aria-busy="true"
        >
          <span className="skeleton" style={{ height: 52, width: '42%' }} />
          <span className="skeleton" style={{ height: 48, width: '88%' }} />
          {Array.from({ length: 6 }, (_, i) => (
            <span
              key={i}
              className="skeleton"
              style={{ height: 22, width: `${64 + (i % 3) * 9}%` }}
            />
          ))}
        </div>
      );
    }
    return (
      <div className={styles.proofCard}>
        <p className="notice" data-tone="warn">
          <strong>Couldn’t read the latest proof yet.</strong> It retries shortly.
        </p>
      </div>
    );
  }
  if (!latest.data) {
    return (
      <div className={styles.proofCard} ref={receipt} data-ready={ready || undefined}>
        {latest.error ? (
          <p className="notice" data-tone="warn">
            <strong>Couldn’t refresh the latest proof on {CLUSTER}.</strong> {latest.error}
          </p>
        ) : (
          <p className={styles.proofLead}>
            No cover has tripped on {CLUSTER} yet. When one does, its signed price and the
            transaction that paid it appear here.
          </p>
        )}
      </div>
    );
  }
  const { address, cover: c, proof, proofError } = latest.data;
  const feed = feedName(c.feedId);
  const tripped = coverPrice(c, c.tripPrice);
  const trigger = coverPrice(c, c.barrier);
  const conf = coverPrice(c, c.tripConf);
  const confPct = confidencePercent(c.tripConf, c.tripPrice);
  const crossed = c.direction === 'down' ? '≤' : '≥';
  const expo = String(c.expo).replace('-', '−');
  const startDay = new Date(c.windowStart * 1000).toISOString().slice(0, 10);
  const endDay = new Date(c.windowEnd * 1000).toISOString().slice(0, 10);
  const deadline = c.windowEnd + c.graceSecs;
  const deadlineDay = new Date(deadline * 1000).toISOString().slice(0, 10);
  const spansDays = startDay !== endDay;
  const stamp = (unix: number) => (spansDays ? utc(unix, true).replace(' UTC', '') : clock(unix));
  const deadlineStamp = (unix: number) =>
    spansDays || deadlineDay !== endDay ? utc(unix, true).replace(' UTC', '') : clock(unix);
  const checks = [
    { label: 'Verification level', value: 'Full · Pyth signer quorum' },
    { label: 'Feed and exponent', value: `${feed} · expo ${expo}` },
    {
      label: 'Published in the window',
      value: `${stamp(c.windowStart)} ≤ ${stamp(c.tripPublishTime)} ≤ ${stamp(c.windowEnd)} UTC`,
    },
    {
      label: 'Confidence inside the limit',
      value:
        tripped > 0 && confPct !== undefined
          ? `± ${confidence(conf)} (${formatConfidencePercent(confPct)}) ≤ ${(c.maxConfBps / 100).toFixed(2)}%`
          : `± ${confidence(conf)}`,
    },
    {
      label: 'Price at or beyond the trigger',
      value: `$${price(tripped)} ${crossed} $${price(trigger)}`,
    },
    {
      label: 'Submitted before the grace ended',
      value: `≤ ${deadlineStamp(deadline)} UTC`,
    },
  ];

  return (
    <div className={styles.proofCard} ref={receipt} data-ready={ready || undefined}>
      {latest.error ? (
        <p className="notice" data-tone="warn">
          <strong>Showing the last successful proof read.</strong> The latest refresh failed:{' '}
          {latest.error} It retries shortly.
        </p>
      ) : null}
      <header className={styles.proofHead}>
        <div className={styles.paidBlock}>
          <KissMark size={32} />
          <div>
            <span className="status" data-status="tripped">
              Paid
            </span>
            <p className={styles.paidAmount}>
              {usdc(c.payout)} <span>USDC</span>
            </p>
          </div>
        </div>
        <div className={styles.proofMeta}>
          <span>Pyth {feed}</span>
          <time className="mono" dateTime={new Date(c.tripPublishTime * 1000).toISOString()}>
            {utc(c.tripPublishTime, true)}
          </time>
        </div>
      </header>

      <p className={styles.proofLead}>
        Pyth published {feed} at <span className={styles.red}>${price(tripped)}</span>, at or{' '}
        {c.direction === 'down' ? 'below' : 'above'} a cover’s ${price(trigger)} trigger. The
        program checked that signed price and paid the buyer{' '}
        <span className={styles.paid}>{usdc(c.payout)} USDC</span> in the same instruction.
      </p>

      <div className={styles.checksBlock}>
        <h3 className={styles.checksTitle}>The program checked</h3>
        <ol className={styles.checks} aria-label="The program's proof checks">
          {checks.map((check, i) => (
            <li key={check.label}>
              <span className={`mono ${styles.checkIndex}`} aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className={styles.checkLabel}>{check.label}</span>
              <span className={`mono ${styles.checkValue}`}>{check.value}</span>
              <span className={styles.checkMark} style={{ ['--i' as string]: i }}>
                <CheckIcon />
                <span className="visually-hidden">Passed</span>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className={styles.proofActions}>
        <Link className="btn" href={`/covers/${address.toBase58()}`}>
          Open the cover
          <ArrowIcon />
        </Link>
        {proof ? (
          <a
            className="btn btn-quiet"
            href={explorerUrl('tx', proof.signature)}
            target="_blank"
            rel="noreferrer"
          >
            Proof transaction <span className="mono">{short(proof.signature, 6)}</span>
            <ExternalIcon />
          </a>
        ) : (
          <span className={styles.proofMissing}>
            Proof transaction unavailable{proofError ? `: ${proofError}` : '.'}
          </span>
        )}
        <span className="source">
          {latest.error ? `Last read from ${CLUSTER}; retrying.` : `Read from ${CLUSTER}.`}
        </span>
      </div>
    </div>
  );
}

/** Invariant I1, read from chain in the visitor's browser: vault = makers' free + armed escrow. */
export function VaultLive() {
  const book = usePoll(
    async () => {
      const { vault, makers, covers } = await loadBook();
      const armed = covers.filter((c) => c.cover.status === 'armed');
      return {
        vault,
        free: makers.reduce((s, m) => s + m.free, 0n),
        escrow: armed.reduce((s, c) => s + c.cover.payout, 0n),
        armed: armed.length,
      };
    },
    20_000,
    'landing-vault',
  );
  const [shortSamples, setShortSamples] = useState(0);
  const b = book.data;

  // I1 is a sampled read: the vault, makers and covers are separate RPC calls. Count only
  // successful samples, and require two short reads before calling the deployment unsafe.
  useEffect(() => {
    if (!b) return;
    setShortSamples((count) => (vaultRelation(b.vault, b.free + b.escrow) === '<' ? count + 1 : 0));
  }, [b]);

  if (!b) {
    if (book.error) {
      return (
        <p className="notice" data-tone="warn">
          <strong>Couldn’t read the vault on {CLUSTER}.</strong> {book.error}
        </p>
      );
    }
    if (book.loading) return <span className="skeleton" style={{ height: 200 }} aria-busy="true" />;
    return (
      <p className="notice" data-tone="warn">
        <strong>Couldn’t read the vault yet.</strong> It retries shortly.
      </p>
    );
  }
  const relation = vaultRelation(b.vault, b.free + b.escrow);
  const state = relation === '<' ? 'short' : relation === '≥' ? 'above' : 'balanced';
  const stale = Boolean(book.error);
  const persistentShort = relation === '<' && shortSamples >= 2 && !stale;
  const extra = b.vault > b.free + b.escrow ? b.vault - b.free - b.escrow : 0n;
  const total = Number(b.vault);
  const freePct = total > 0 ? (Number(b.free) / total) * 100 : 0;
  const escrowPct = total > 0 ? (Number(b.escrow) / total) * 100 : 0;
  const extraPct = total > 0 ? (Number(extra) / total) * 100 : 0;
  const barLabel = `Vault ${usdc(b.vault)} USDC: ${usdc(b.free)} makers' free capital, ${usdc(
    b.escrow,
  )} escrowed for ${b.armed} armed cover${b.armed === 1 ? '' : 's'}${
    extra > 0n ? `, and ${usdc(extra)} unattributed` : ''
  }.`;

  return (
    <figure className={styles.vaultLedger} aria-label="The vault, sampled from chain">
      <div className={styles.vaultHead}>
        <span className="source">
          {stale ? `Last sample from ${CLUSTER}` : `Sampled from ${CLUSTER}`}
        </span>
        <span className={styles.invariant} data-state={stale ? 'stale' : state}>
          I1 · {stale ? 'stale sample' : `${state} sample`}
        </span>
      </div>
      {stale ? (
        <p className="notice" data-tone="warn">
          <strong>Showing the last successful vault sample.</strong> The latest refresh failed; it
          retries shortly.
        </p>
      ) : null}
      <div className={styles.equation} data-relation={relation}>
        <div>
          <span className={styles.eqValue}>{usdc(b.vault)}</span>
          <span className={styles.eqLabel}>in the vault</span>
        </div>
        <span className={styles.eqOp}>{relation}</span>
        <div>
          <span className={styles.eqValue}>{usdc(b.free)}</span>
          <span className={styles.eqLabel}>makers’ free capital</span>
        </div>
        <span className={styles.eqOp}>+</span>
        <div>
          <span className={styles.eqValue}>{usdc(b.escrow)}</span>
          <span className={styles.eqLabel}>
            escrowed for {b.armed} armed cover{b.armed === 1 ? '' : 's'}
          </span>
        </div>
      </div>
      {relation === '<' ? (
        <p className="notice" data-tone="warn">
          <strong>
            {persistentShort
              ? 'The vault has read below its liabilities twice.'
              : 'This sample reads below liabilities.'}
          </strong>{' '}
          {persistentShort
            ? 'Do not buy cover until it is resolved.'
            : 'The vault, makers and covers are read separately, so a transaction between the calls can cause a short sample. The next read rechecks it.'}
        </p>
      ) : (
        <>
          <div className={styles.solvencyBar} role="img" aria-label={barLabel}>
            <span
              className={`${styles.segment} ${styles.freeSegment}`}
              style={{ transform: `translateX(0%) scaleX(${freePct / 100})` }}
            />
            <span
              className={`${styles.segment} ${styles.escrowSegment}`}
              style={{ transform: `translateX(${freePct}%) scaleX(${escrowPct / 100})` }}
            />
            <span
              className={`${styles.segment} ${styles.extraSegment}`}
              style={{
                transform: `translateX(${freePct + escrowPct}%) scaleX(${extraPct / 100})`,
              }}
            />
          </div>
          <figcaption className={styles.solvencyLegend}>
            <span>
              <span className={styles.key} data-kind="free" aria-hidden="true" /> Makers’ free
              capital
            </span>
            <span>
              <span className={styles.key} data-kind="escrow" aria-hidden="true" /> Escrowed payouts
            </span>
            {extra > 0n ? (
              <span>
                <span className={styles.key} data-kind="extra" aria-hidden="true" /> Unattributed
              </span>
            ) : null}
          </figcaption>
        </>
      )}
    </figure>
  );
}
