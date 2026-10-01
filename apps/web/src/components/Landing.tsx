'use client';

// The landing page's live parts: the risk instrument, the latest real payout and the vault.
// Every number here comes from Pyth, from chain, or from the model, and says which.
import { askFor, DEFAULT_POLICY, premiumFor, touchProbability, triggerFor } from '@kiss/pricing';
import { fetchCovers, fetchMakers, fetchVaultBalance } from '@kiss/sdk';
import { useConnection } from '@solana/wallet-adapter-react';
import Link from 'next/link';
import { useState } from 'react';
import { COVER_CLUSTER_LABEL, DEPLOYMENT, explorerUrl, READOUT_SIGMA } from '@/lib/config';
import { coverPrice, feedName, findProof } from '@/lib/covers';
import { loadPrices, MARKETS, type Market } from '@/lib/data';
import { confidence, distance, percent, price, short, usdc, utc } from '@/lib/format';
import { usePoll } from '@/lib/hooks';
import { WINDOWS, type WindowKey } from '@/lib/terms';
import { ArrowIcon, ExternalIcon } from './Icons';
import styles from './Landing.module.css';
import { Segmented } from './Segmented';

const LEVERAGE = ['3', '5', '10', '20'] as const;
// The hero reads out the windows a position is held over; the ticket also offers 10 minutes.
const HERO_WINDOWS = ['1 h', '24 h', '3 d', '7 d'] as const satisfies readonly WindowKey[];
/**
 * A new Jupiter position's liquidation sits at 1/leverage from entry, less what the venue keeps:
 * the 0.06% open and close fees and its 500x maintenance margin (RESEARCH.md §4). Borrow fees,
 * which accrue later, are left out; a connected wallet reads the real price.
 */
const NEW_POSITION_COSTS = 0.0034;
const PAYOUT = 100_000_000n;

/** Rounds a trigger to cents on the side that keeps the buffer. */
function roundTrigger(value: number, direction: 'down' | 'up'): number {
  return (direction === 'down' ? Math.ceil(value * 100) : Math.floor(value * 100)) / 100;
}

export function RiskInstrument() {
  const prices = usePoll(loadPrices, 2_000, 'prices');
  const [market, setMarket] = useState<Market>('SOL');
  const [side, setSide] = useState<'long' | 'short'>('long');
  const [leverage, setLeverage] = useState<(typeof LEVERAGE)[number]>('10');
  const [windowKey, setWindowKey] = useState<WindowKey>('24 h');

  const spot = prices.data?.[market];
  const sigma = READOUT_SIGMA[market];
  const reach = 1 / Number(leverage) - NEW_POSITION_COSTS;
  const liquidation = spot ? spot.price * (side === 'long' ? 1 - reach : 1 + reach) : undefined;
  const trig = liquidation ? triggerFor(liquidation, side) : undefined;
  const trigger = trig ? roundTrigger(trig.barrier, trig.direction) : undefined;
  const chance =
    spot && trig && trigger
      ? touchProbability(spot.price, trigger, sigma, WINDOWS[windowKey], trig.direction)
      : undefined;
  const premium = chance !== undefined ? premiumFor(PAYOUT, askFor(chance, DEFAULT_POLICY)) : 0n;
  const query = new URLSearchParams({
    market,
    side: side === 'long' ? 'down' : 'up',
    window: windowKey.replace(' ', ''),
    payout: '100',
    ...(trigger ? { trigger: trigger.toFixed(2) } : {}),
  });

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
        <span className={styles.live}>
          <span className="live-dot" aria-hidden="true" /> Pyth, live
        </span>
      </div>
      <p className={styles.spot}>
        <span className="mono">{spot ? `$${price(spot.price)}` : '—'}</span>
        <span className="source">
          {spot ? `± ${confidence(spot.conf)}` : prices.error ? 'price unavailable' : 'loading'}
        </span>
      </p>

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

      <div className={styles.result} aria-live="polite">
        <p className={styles.chance}>{chance === undefined ? '—' : percent(chance)}</p>
        <p className={styles.sentence}>
          chance {market} touches{' '}
          <span className="mono">{trigger ? `$${price(trigger)}` : '—'}</span> in the next{' '}
          {windowKey}
        </p>
        <span className={styles.meter} aria-hidden="true">
          <span style={{ transform: `scaleX(${Math.max(0.006, Math.min(1, chance ?? 0))})` }} />
        </span>
        <p className="source">
          {liquidation && spot ? (
            <>
              A new {leverage}x {side} liquidates near ${price(liquidation)} (
              {distance(spot.price, liquidation)}); the trigger sits 0.5% before it.
            </>
          ) : (
            'Waiting for the live price.'
          )}
        </p>
      </div>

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
      <p className="source">
        Model: σ {Math.round(sigma * 100)}%, no drift, the makers’ default markup. Not a forecast;
        makers’ signed quotes are the real prices.
      </p>
    </section>
  );
}

/** The newest cover a Pyth price tripped on the cover cluster, and the transaction that paid it. */
export function LiveProof() {
  const { connection } = useConnection();
  const latest = usePoll(
    async () => {
      const tripped = await fetchCovers(connection, DEPLOYMENT.programId, { status: 'tripped' });
      const newest = tripped.sort((a, b) => b.cover.tripPublishTime - a.cover.tripPublishTime)[0];
      if (!newest) return null;
      const proof = await findProof(connection, DEPLOYMENT.programId, newest.address).catch(
        () => null,
      );
      return { ...newest, proof };
    },
    120_000,
    'landing-proof',
  );

  if (latest.data === undefined) {
    return (
      <div className={styles.proofCard} aria-busy="true">
        <span className="skeleton" style={{ height: 34, width: '70%' }} />
        <span className="skeleton" style={{ height: 120 }} />
      </div>
    );
  }
  if (!latest.data) {
    return (
      <div className={styles.proofCard}>
        <p className={styles.proofLead}>
          No cover has tripped on {COVER_CLUSTER_LABEL} yet. When one does, its signed price and the
          transaction that paid it appear here.
        </p>
      </div>
    );
  }
  const { address, cover: c, proof } = latest.data;
  const feed = feedName(c.feedId);
  const tripped = coverPrice(c, c.tripPrice);
  const trigger = coverPrice(c, c.barrier);
  return (
    <div className={styles.proofCard}>
      <p className={styles.proofLead}>
        Pyth published {feed} at <span className={styles.red}>${price(tripped)}</span>, at or{' '}
        {c.direction === 'down' ? 'below' : 'above'} a cover’s ${price(trigger)} trigger. The
        program checked that signed price and paid the buyer{' '}
        <span className={styles.paid}>{usdc(c.payout)} USDC</span> in the same instruction.
      </p>
      <dl className={styles.proofFacts}>
        <div>
          <dt>Published by Pyth</dt>
          <dd className="mono">{utc(c.tripPublishTime, true)}</dd>
        </div>
        <div>
          <dt>Proven price</dt>
          <dd className="mono">
            ${price(tripped)} ± {confidence(coverPrice(c, c.tripConf))}
          </dd>
        </div>
        <div>
          <dt>Trigger</dt>
          <dd className="mono">
            {c.direction === 'down' ? '≤' : '≥'} ${price(trigger)}
          </dd>
        </div>
        <div>
          <dt>Window</dt>
          <dd className="mono">
            {utc(c.windowStart)} to {utc(c.windowEnd)}
          </dd>
        </div>
        <div>
          <dt>Verification</dt>
          <dd>Full, the Pyth signer quorum</dd>
        </div>
        <div>
          <dt>Paid to the buyer</dt>
          <dd className="mono">{usdc(c.payout)} USDC</dd>
        </div>
      </dl>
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
        ) : null}
        <span className="source">Read live from {COVER_CLUSTER_LABEL}.</span>
      </div>
    </div>
  );
}

/** Invariant I1, read from chain in the visitor's browser: vault = makers' free + armed escrow. */
export function VaultLive() {
  const { connection } = useConnection();
  const book = usePoll(
    async () => {
      const [vault, makers, armed] = await Promise.all([
        fetchVaultBalance(connection, DEPLOYMENT.programId),
        fetchMakers(connection, DEPLOYMENT.programId),
        fetchCovers(connection, DEPLOYMENT.programId, { status: 'armed' }),
      ]);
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
  const b = book.data;
  if (!b) {
    return book.error ? (
      <p className="notice" data-tone="warn">
        <strong>Couldn’t read the vault on {COVER_CLUSTER_LABEL}.</strong> It retries shortly.
      </p>
    ) : (
      <span className="skeleton" style={{ height: 96 }} />
    );
  }
  const relation = b.vault === b.free + b.escrow ? '=' : b.vault > b.free + b.escrow ? '≥' : '<';
  return (
    <figure className={styles.equation} aria-label="The vault, read from chain">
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
    </figure>
  );
}
