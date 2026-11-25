'use client';

import { touchProbability } from '@kiss/pricing';
import {
  associatedTokenAddress,
  type CoverAccount,
  confirmSignature,
  createAssociatedTokenAccountIdempotentIx,
  fetchCover,
  findKissError,
  proofDeadline,
  proveTouchIx,
  pushFeedAddress,
  readPushFeeds,
  settleExpiredIx,
} from '@kiss/sdk';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey, Transaction } from '@solana/web3.js';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CLUSTER, DEPLOYMENT, explorerUrl, READOUT_SIGMA } from '@/lib/config';
import { coverPrice, feedName, findProof, loadCoverHistory, phase, proofGap } from '@/lib/covers';
import { loadPrices, type Market, marketOf } from '@/lib/data';
import { confidence, distance, duration, percent, price, short, usdc, utc } from '@/lib/format';
import { useChainNow, usePoll } from '@/lib/hooks';
import { readConnection } from '@/lib/rpc';
import { KissLoader, KissMark } from './Brand';
import styles from './CoverView.module.css';
import { CheckIcon, CopyIcon, ExternalIcon, ShareIcon } from './Icons';
import { PriceTrace } from './PriceTrace';

export function CoverView({ address }: { address: string }) {
  const key = useMemo(() => {
    try {
      return new PublicKey(address);
    } catch {
      return null;
    }
  }, [address]);
  if (!key) {
    return (
      <div className="frame page">
        <h1 className="visually-hidden">Not a cover address</h1>
        <p className="notice" data-tone="warn">
          <strong>That isn’t a cover address.</strong> A cover address is a base58 public key, like
          the one in your transaction.
        </p>
      </div>
    );
  }
  return <Cover address={key} />;
}

function Cover({ address }: { address: PublicKey }) {
  const now = useChainNow();
  const cover = usePoll(
    () => fetchCover(readConnection, DEPLOYMENT.programId, address),
    5_000,
    `cover:${address.toBase58()}`,
  );
  const prices = usePoll(loadPrices, 2_000, 'prices');
  // No account: its buyer may have closed it (ADR 0017); its transactions still tell it all.
  const history = usePoll(
    cover.data === null
      ? () => loadCoverHistory(readConnection, address, DEPLOYMENT.programId)
      : null,
    600_000,
    `history:${address.toBase58()}:${cover.data === null}`,
  );
  const closed = cover.data === null && history.data ? history.data : undefined;
  const c = cover.data ?? closed?.cover;
  // A cover that trips while it is on screen gets its moment: the buyer was just paid.
  const lastStatus = useRef<CoverAccount['status']>(undefined);
  const [justTripped, setJustTripped] = useState(false);
  useEffect(() => {
    if (!c) return;
    if (lastStatus.current === 'armed' && c.status === 'tripped') setJustTripped(true);
    lastStatus.current = c.status;
  }, [c]);
  const proof = usePoll(
    c?.status === 'tripped'
      ? () => findProof(readConnection, DEPLOYMENT.programId, address, c)
      : null,
    600_000,
    `proof:${address.toBase58()}:${c?.status}:${c?.windowStart}:${c?.windowEnd}`,
  );

  if (
    (cover.loading || (cover.data === null && history.data === undefined && !history.error)) &&
    !c
  ) {
    return (
      <div className={`frame page ${styles.loading}`}>
        <h1 className="visually-hidden">Cover {short(address, 6)}</h1>
        <KissLoader label="Reading the cover from chain" size={72} />
      </div>
    );
  }
  if (!c) {
    // A read that failed says so; only a read that found nothing says there is no cover.
    const error = cover.error ?? history.error;
    return (
      <div className="frame page">
        <h1 className="visually-hidden">Cover {short(address, 6)}</h1>
        <p className="notice" data-tone="warn">
          {error ? (
            <>
              <strong>Couldn’t read this cover from {CLUSTER} yet.</strong> {error}
            </>
          ) : (
            <>
              <strong>
                No cover at {short(address, 6)} on {CLUSTER}.
              </strong>{' '}
              Check the address, or the cluster this app points at.
            </>
          )}
        </p>
      </div>
    );
  }

  const feed = feedName(c.feedId);
  const market = marketOf(c.feedId);
  const spot = market ? prices.data?.[market] : undefined;
  const trigger = coverPrice(c, c.barrier);
  const stage = phase(c, now);

  return (
    <div className="frame page">
      <header className={styles.head}>
        <nav className={styles.crumb} aria-label="Breadcrumb">
          <Link href="/covers">My covers</Link>
          <span aria-hidden="true">/</span>
          <span className="mono">{short(address, 6)}</span>
        </nav>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>
            {feed} {c.direction === 'down' ? 'at or below' : 'at or above'}{' '}
            <span className={styles.trigger}>${price(trigger)}</span>
          </h1>
          <div className={styles.share}>
            {c.status === 'tripped' ? (
              <ShareProof
                text={`A Kiss cover just paid out: Pyth printed ${feed} at $${price(coverPrice(c, c.tripPrice))}, ${c.direction === 'down' ? 'at or below' : 'at or above'} its $${price(trigger)} trigger, and the buyer was paid ${usdc(c.payout)} ${CLUSTER === 'mainnet' ? 'USDC' : `test USDC on ${CLUSTER}`} in the same instruction. Check the proof:`}
              />
            ) : null}
            <CopyLink />
          </div>
        </div>
        <p className={styles.state}>
          <span className="status" data-status={c.status}>
            {c.status}
          </span>
          <span>{stageLine(c, stage, now)}</span>
        </p>
      </header>

      {closed ? (
        <p className="notice">
          <strong>Closed by its buyer, who took the cover’s rent back.</strong> Nothing of it is
          left on chain, so this page reads it from its transactions: the terms from the maker’s
          signed quote in the{' '}
          <a href={explorerUrl('tx', closed.fill)} target="_blank" rel="noreferrer">
            fill
          </a>
          , the outcome from the program’s logs
          {closed.close ? (
            <>
              {' '}
              (
              <a href={explorerUrl('tx', closed.close)} target="_blank" rel="noreferrer">
                the close
              </a>
              )
            </>
          ) : null}
          .
        </p>
      ) : null}

      {justTripped ? (
        <div className={styles.celebrate} role="status">
          <KissLoader progress={1} size={72} label="Touched" />
          <div>
            <p className={styles.celebrateTitle}>Touched. The buyer was just paid.</p>
            <p>
              Pyth printed ${price(coverPrice(c, c.tripPrice))} at {utc(c.tripPublishTime)}, the
              keeper posted the signed price, and the program sent{' '}
              <span className={styles.paid}>{usdc(c.payout)} USDC</span> to the buyer in the same
              instruction.
            </p>
          </div>
        </div>
      ) : null}

      <div className={styles.grid}>
        <div className={styles.main}>
          {c.status === 'tripped' ? (
            <ProofCard
              cover={c}
              address={address}
              proof={proof.data}
              loading={proof.loading}
              error={proof.error}
              closed={Boolean(closed)}
            />
          ) : c.status === 'expired' ? (
            <section className={`card ${styles.outcome}`}>
              <h2>Expired, settled to the maker</h2>
              <p>
                No signed price proved a touch{' '}
                {closed
                  ? 'from inside its window before the grace period ended'
                  : `before ${utc(proofDeadline(c), true)}`}
                , so the {usdc(c.payout)} USDC escrow was credited back to the maker. That is the
                cover’s other outcome, and anyone can settle it.
              </p>
            </section>
          ) : (
            <LiveReadout cover={c} spot={spot?.price} now={now} market={market} />
          )}

          {c.status === 'tripped' ? (
            <TouchTimeline cover={c} />
          ) : c.status === 'armed' ? (
            <section className={`card ${styles.chart}`} aria-labelledby="chart-title">
              <h2 id="chart-title" className={styles.cardTitle}>
                Live price against the trigger
              </h2>
              <PriceTrace
                spot={spot}
                trigger={trigger}
                windowStart={c.windowStart}
                windowEnd={c.windowEnd}
              />
            </section>
          ) : null}

          {stage === 'open' || stage === 'grace' ? (
            <ProveYourself cover={c} address={address} now={now} onDone={cover.refresh} />
          ) : null}
        </div>

        <aside className={styles.aside}>
          {stage === 'settleable' ? (
            <Settle cover={c} address={address} onDone={cover.refresh} />
          ) : null}
          <Terms cover={c} address={address} closed={Boolean(closed)} />
        </aside>
      </div>
    </div>
  );
}

/** Where in its window a cover was touched: the window as a bar, the touch as the mark. */
function TouchTimeline({ cover: c }: { cover: CoverAccount }) {
  const span = Math.max(1, c.windowEnd - c.windowStart);
  const at = Math.min(1, Math.max(0, (c.tripPublishTime - c.windowStart) / span));
  const tripped = coverPrice(c, c.tripPrice);
  const trigger = coverPrice(c, c.barrier);
  return (
    <section className={`card ${styles.chart}`} aria-labelledby="touch-title">
      <h2 id="touch-title" className={styles.cardTitle}>
        The touch, inside the window
      </h2>
      <div className={styles.touch} style={{ ['--at' as string]: String(at) }}>
        <span className={styles.touchTrack} aria-hidden="true">
          <span />
        </span>
        <span className={styles.touchMark} aria-hidden="true">
          <KissMark size={26} />
        </span>
        <span className={styles.touchLabel}>
          <b className="mono">{utc(c.tripPublishTime)}</b>
          <span>touched, {duration(c.tripPublishTime - c.windowStart)} in</span>
        </span>
        <span className={styles.touchEnds}>
          <span>
            <b className="mono">{utc(c.windowStart)}</b> opens
          </span>
          <span>
            <b className="mono">{utc(c.windowEnd)}</b> closes
          </span>
        </span>
      </div>
      <p className="source">
        Pyth printed ${price(tripped)} ± {confidence(coverPrice(c, c.tripConf))},{' '}
        {c.direction === 'down' ? 'at or below' : 'at or above'} the ${price(trigger)} trigger by{' '}
        {confidence(Math.abs(tripped - trigger))}. Times are Pyth’s publish times, which the program
        checks against the window.
      </p>
    </section>
  );
}

/** A post on X with the proof's link: a payout anyone can verify is worth showing. */
function ShareProof({ text }: { text: string }) {
  return (
    <button
      type="button"
      className="btn btn-sm"
      onClick={() => {
        const url = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(window.location.href)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      }}
    >
      <ShareIcon />
      Share the proof
    </button>
  );
}

/** Copies this page's address: a cover, and its proof, are meant to be shared. */
function CopyLink() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 1_600);
        } catch {
          // Clipboard access can be refused; the address bar still has the link.
        }
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      {copied ? 'Link copied' : 'Copy link'}
    </button>
  );
}

function stageLine(c: CoverAccount, stage: ReturnType<typeof phase>, now: number): string {
  switch (stage) {
    case 'pending':
      return `Window opens in ${duration(c.windowStart - now)}.`;
    case 'open':
      return `Window open: ${duration(c.windowEnd - now)} left.`;
    case 'grace':
      return `Window closed. Proofs of a touch inside it are accepted for ${duration(proofDeadline(c) - now)} more.`;
    case 'settleable':
      return 'Window and grace are over with no proof: anyone can settle it now.';
    case 'tripped':
      return `Paid ${usdc(c.payout)} USDC to the buyer.`;
    case 'expired':
      return 'Settled to the maker.';
  }
}

function LiveReadout(props: {
  cover: CoverAccount;
  spot: number | undefined;
  now: number;
  market: Market | undefined;
}) {
  const c = props.cover;
  const trigger = coverPrice(c, c.barrier);
  const remaining = Math.max(0, c.windowEnd - Math.max(props.now, c.windowStart));
  const sigma = props.market ? READOUT_SIGMA[props.market] : undefined;
  const chance =
    props.spot && remaining > 0 && sigma !== undefined
      ? touchProbability(props.spot, trigger, sigma, remaining, c.direction)
      : undefined;
  const span = Math.max(1, c.windowEnd - c.windowStart);
  const elapsed = Math.min(1, Math.max(0, (props.now - c.windowStart) / span));
  return (
    <section className={`card ${styles.live}`} aria-label="Live readout">
      <dl className={styles.facts}>
        <div>
          <dt>Spot, Pyth</dt>
          <dd className="mono">{props.spot ? `$${price(props.spot)}` : '–'}</dd>
        </div>
        <div>
          <dt>To the trigger</dt>
          <dd className="mono">{props.spot ? distance(props.spot, trigger) : '–'}</dd>
        </div>
        <div>
          <dt>Chance of a touch before it ends</dt>
          <dd className={`mono ${styles.red}`}>{chance === undefined ? '–' : percent(chance)}</dd>
        </div>
        <div>
          <dt>Escrowed for the buyer</dt>
          <dd className="mono">{usdc(c.payout)} USDC</dd>
        </div>
      </dl>
      <div className={styles.timeline}>
        <span className={styles.track} aria-hidden="true">
          <span style={{ transform: `scaleX(${elapsed})` }} />
        </span>
        <span className="source">
          Opened {utc(c.windowStart)} · closes {utc(c.windowEnd)} · proofs until{' '}
          {utc(proofDeadline(c))}
        </span>
      </div>
      <p className="source">
        {sigma === undefined
          ? 'Chance: unavailable for this feed. The keeper still watches every Pyth update.'
          : `Chance: model, σ ${Math.round(sigma * 100)}%, no drift. The keeper watches every Pyth update and proves a touch the moment one prints; anyone else can too.`}
      </p>
    </section>
  );
}

function ProofCard(props: {
  cover: CoverAccount;
  address: PublicKey;
  proof: Awaited<ReturnType<typeof findProof>> | undefined;
  loading: boolean;
  error?: string;
  /** Closed by its buyer: the confidence limit was the Config's at the fill, in no transaction. */
  closed: boolean;
}) {
  const c = props.cover;
  const tripped = coverPrice(c, c.tripPrice);
  const conf = coverPrice(c, c.tripConf);
  return (
    <section className={styles.proof} aria-labelledby="proof-title">
      <h2 id="proof-title">Touched, proven, paid</h2>
      <p className={styles.proofLead}>
        Pyth published {feedName(c.feedId)} at <span className={styles.red}>${price(tripped)}</span>
        , {c.direction === 'down' ? 'at or below' : 'at or above'} the trigger, inside the window.
        The program checked the signed price and paid{' '}
        <span className={styles.paid}>{usdc(c.payout)} USDC</span> to the buyer in the same
        instruction.
      </p>
      <dl className={styles.proofFacts}>
        <div>
          <dt>Feed</dt>
          <dd>{feedName(c.feedId)}</dd>
        </div>
        <div>
          <dt>Proven price</dt>
          <dd className="mono">
            ${price(tripped)} ± {confidence(conf)}
          </dd>
        </div>
        <div>
          <dt>Published</dt>
          <dd className="mono">{utc(c.tripPublishTime, true)}</dd>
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
        {props.closed ? null : (
          <div>
            <dt>Confidence limit</dt>
            <dd className="mono">{(c.maxConfBps / 100).toFixed(2)}% of price</dd>
          </div>
        )}
        <div>
          <dt>Proof transaction</dt>
          <dd className="mono">
            {props.proof ? (
              <a href={explorerUrl('tx', props.proof.signature)} target="_blank" rel="noreferrer">
                {short(props.proof.signature, 8)}
              </a>
            ) : props.loading ? (
              'finding…'
            ) : (
              (props.error ?? 'proof history unavailable')
            )}
          </dd>
        </div>
        {props.proof?.priceUpdate ? (
          <div>
            <dt>Price-update account</dt>
            <dd className="mono">
              <a
                href={explorerUrl('address', props.proof.priceUpdate)}
                target="_blank"
                rel="noreferrer"
              >
                {short(props.proof.priceUpdate, 8)}
              </a>
            </dd>
          </div>
        ) : null}
      </dl>
      <div className={styles.verify}>
        <p className="label">Check it yourself</p>
        <code>node apps/keeper/src/cli.ts show --cover {props.address.toBase58()}</code>
        <p className="source">
          The same rules run on-chain for every proof: Full verification, the cover’s feed and
          exponent, a publish time inside the window, the confidence limit, the price at or beyond
          the trigger.
        </p>
      </div>
    </section>
  );
}

/**
 * Anyone can resolve a cover, not only our keeper. The cluster's Pyth push-feed account is itself a
 * fully verified price update: whenever its price trips the cover, one prove_touch with it pays the
 * buyer. Keyless; the program checks everything again.
 */
function ProveYourself(props: {
  cover: CoverAccount;
  address: PublicKey;
  now: number;
  onDone: () => void;
}) {
  const { cover: c, address } = props;
  const { connection } = useConnection();
  const wallet = useWallet();
  const feed = usePoll(
    () => readPushFeeds(readConnection, [c.feedId]).then((m) => m.get(c.feedId) ?? null),
    3_000,
    `push:${c.feedId}`,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const tick = feed.data;
  const gap = tick ? proofGap(tick, c) : undefined;

  const prove = async () => {
    if (!wallet.publicKey || !wallet.sendTransaction) {
      window.dispatchEvent(new Event('kiss:connect'));
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      const ata = associatedTokenAddress(c.buyer, DEPLOYMENT.usdcMint);
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
      const tx = new Transaction({ feePayer: wallet.publicKey, blockhash, lastValidBlockHeight });
      // The payout needs the buyer's USDC account; recreate it if they closed it (PROTOCOL.md §7).
      if (!(await connection.getAccountInfo(ata))) {
        tx.add(
          createAssociatedTokenAccountIdempotentIx(wallet.publicKey, c.buyer, DEPLOYMENT.usdcMint),
        );
      }
      tx.add(proveTouchIx(DEPLOYMENT, address, pushFeedAddress(c.feedId), ata));
      const sig = await wallet.sendTransaction(tx, connection);
      await confirmSignature(connection, sig, lastValidBlockHeight);
    } catch (e) {
      const kiss = findKissError((e as { error?: unknown }).error ?? e, [(e as Error).message]);
      setMessage(
        kiss?.name === 'NotArmed'
          ? 'Someone proved it first: the buyer is paid.'
          : kiss?.name === 'NotCrossed' || kiss?.name === 'OutsideWindow'
            ? 'The on-chain price moved on before your transaction ran, so nothing was paid. Try again when it trips.'
            : /reject|declin|denied|cancel/i.test((e as Error).message)
              ? 'You declined in your wallet. Nothing was sent.'
              : (kiss?.message ?? (e as Error).message),
      );
    } finally {
      setBusy(false);
      props.onDone();
    }
  };

  return (
    <section className={`card ${styles.prove}`} aria-labelledby="prove-title">
      <h2 id="prove-title" className={styles.cardTitle}>
        Prove it yourself
      </h2>
      <p>
        You don’t need our keeper. Pyth keeps a fully verified {feedName(c.feedId)} price on{' '}
        {CLUSTER}; whenever it trips this cover, anyone can submit it and the program pays the
        buyer.
      </p>
      {tick ? (
        <p aria-live="polite" className={styles.tick}>
          Latest on-chain price{' '}
          <span className="mono">
            ${price(coverPrice(c, tick.price))} ± {confidence(coverPrice(c, tick.conf))}
          </span>
          , published {utc(tick.publishTime)} ({duration(props.now - tick.publishTime)} ago).{' '}
          {gap ? (
            <>It doesn’t prove this cover: {gap}.</>
          ) : (
            <b>It proves this cover: at or beyond the trigger, inside the window.</b>
          )}
        </p>
      ) : (
        <p className="hint">
          {feed.error
            ? `Can’t read the push feed on ${CLUSTER}: ${feed.error}`
            : feed.loading
              ? 'Reading the on-chain price…'
              : `Pyth keeps no push feed for this market on ${CLUSTER}.`}
        </p>
      )}
      <button
        type="button"
        className={gap === undefined && tick ? 'btn btn-primary' : 'btn'}
        disabled={busy || !tick || gap !== undefined}
        onClick={() => void prove()}
      >
        {busy ? 'Proving…' : 'Prove the touch'}
      </button>
      {message ? (
        <p className="hint" role="status">
          {message}
        </p>
      ) : null}
      <p className="source">
        Pyth’s sponsored push feed on {CLUSTER}, read every 3 s: it updates every few seconds on
        mainnet and every few minutes on devnet. From a terminal:{' '}
        <code className="mono">
          node apps/keeper/src/cli.ts prove --cover {address.toBase58()} --push-feed
        </code>
      </p>
    </section>
  );
}

function Terms({
  cover: c,
  address,
  closed,
}: {
  cover: CoverAccount;
  address: PublicKey;
  closed: boolean;
}) {
  const accounts: Array<[string, string]> = [
    ['Cover', address.toBase58()],
    ['Buyer', c.buyer.toBase58()],
    ['Maker', c.maker.toBase58()],
  ];
  const rows: Array<[string, string]> = [
    [
      'Trigger',
      `${c.direction === 'down' ? '≤' : '≥'} $${price(coverPrice(c, c.barrier))} (${c.barrier} × 10^${c.expo})`,
    ],
    ['Window opens', utc(c.windowStart, true)],
    ['Window closes', utc(c.windowEnd, true)],
    // Grace and the confidence limit came from the Config at the fill: a closed cover's
    // transactions don't carry them, so they aren't shown rather than guessed.
    ...(closed
      ? []
      : ([['Proofs accepted until', utc(proofDeadline(c), true)]] as Array<[string, string]>)),
    ['Payout', `${usdc(c.payout, true)} USDC`],
    ['Premium paid', `${usdc(c.premium, true)} USDC`],
    ...(closed
      ? []
      : ([['Confidence limit', `${(c.maxConfBps / 100).toFixed(2)}% of price`]] as Array<
          [string, string]
        >)),
    ['Nonce', c.nonce.toString()],
  ];
  return (
    <section className={`card ${styles.terms}`} aria-labelledby="terms-title">
      <h2 id="terms-title" className={styles.cardTitle}>
        Terms, as filled
      </h2>
      <dl>
        {accounts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="mono">
              <a href={explorerUrl('address', v)} target="_blank" rel="noreferrer" title={v}>
                {short(v, 6)}
                <ExternalIcon />
              </a>
            </dd>
          </div>
        ))}
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="mono">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="source">
        {closed
          ? `Read from the cover's transactions on ${CLUSTER}: the maker's signed quote and the program's logs.`
          : `Read from the Cover account on ${CLUSTER}. Terms never change after the fill.`}
      </p>
    </section>
  );
}

function Settle({
  cover: c,
  address,
  onDone,
}: {
  cover: CoverAccount;
  address: PublicKey;
  onDone: () => void;
}) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [message, setMessage] = useState<string>();
  return (
    <section className={`card ${styles.settle}`} aria-labelledby="settle-title">
      <h2 id="settle-title" className={styles.cardTitle}>
        Ready to settle
      </h2>
      <p>
        Settlement is permissionless: it credits the escrow to the maker and moves no tokens. The
        keeper usually does it within seconds.
      </p>
      <button
        type="button"
        className="btn"
        disabled={state === 'busy'}
        onClick={async () => {
          if (!wallet.publicKey || !wallet.sendTransaction) {
            window.dispatchEvent(new Event('kiss:connect'));
            return;
          }
          setState('busy');
          try {
            const { blockhash, lastValidBlockHeight } =
              await connection.getLatestBlockhash('confirmed');
            const tx = new Transaction({
              feePayer: wallet.publicKey,
              blockhash,
              lastValidBlockHeight,
            }).add(settleExpiredIx(DEPLOYMENT.programId, address, c.maker));
            const sig = await wallet.sendTransaction(tx, connection);
            await confirmSignature(connection, sig, lastValidBlockHeight);
            setMessage(undefined);
            setState('idle');
            onDone();
          } catch (e) {
            const kiss = findKissError((e as { error?: unknown }).error ?? e, [
              (e as Error).message,
            ]);
            setMessage(
              kiss?.name === 'NotArmed'
                ? 'Someone settled it first.'
                : (kiss?.message ?? (e as Error).message),
            );
            setState('failed');
            onDone();
          }
        }}
      >
        {state === 'busy' ? 'Settling…' : 'Settle this cover'}
      </button>
      {message ? <p className="hint">{message}</p> : null}
    </section>
  );
}
