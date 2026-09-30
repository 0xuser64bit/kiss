'use client';

import { touchProbability } from '@kiss/pricing';
import {
  associatedTokenAddress,
  type CoverAccount,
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
import { useMemo, useState } from 'react';
import { COVER_CLUSTER_LABEL, DEPLOYMENT, explorerUrl, READOUT_SIGMA } from '@/lib/config';
import { coverPrice, feedName, findProof, phase, proofGap } from '@/lib/covers';
import { loadPrices } from '@/lib/data';
import { confidence, distance, duration, percent, price, short, usdc, utc } from '@/lib/format';
import { useChainNow, usePoll } from '@/lib/hooks';
import styles from './CoverView.module.css';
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
      <div className={styles.page}>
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
  const { connection } = useConnection();
  const now = useChainNow();
  const cover = usePoll(
    () => fetchCover(connection, DEPLOYMENT.programId, address),
    5_000,
    `cover:${address.toBase58()}`,
  );
  const prices = usePoll(loadPrices, 2_000, 'prices');
  const c = cover.data;
  const proof = usePoll(
    c?.status === 'tripped' ? () => findProof(connection, DEPLOYMENT.programId, address) : null,
    600_000,
    `proof:${address.toBase58()}:${c?.status}`,
  );

  if (cover.loading && !c) {
    return (
      <div className={styles.page} aria-busy="true">
        <span className="skeleton" style={{ width: 280, height: 28 }} />
        <span className="skeleton" style={{ height: 160 }} />
      </div>
    );
  }
  if (!c) {
    return (
      <div className={styles.page}>
        <p className="notice" data-tone="warn">
          <strong>
            No cover at {short(address, 6)} on {COVER_CLUSTER_LABEL}.
          </strong>{' '}
          {cover.error ?? 'Check the address, or the cluster this app points at.'}
        </p>
      </div>
    );
  }

  const feed = feedName(c.feedId);
  const market = feed === 'BTC/USD' ? 'BTC' : 'SOL';
  const spot = prices.data?.[market];
  const trigger = coverPrice(c, c.barrier);
  const stage = phase(c, now);

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <p className={styles.crumb}>
          <Link href="/covers">My covers</Link> / <span className="mono">{short(address, 6)}</span>
        </p>
        <h1 className={styles.title}>
          {feed} {c.direction === 'down' ? 'at or below' : 'at or above'}{' '}
          <span className={styles.trigger}>${price(trigger)}</span>
        </h1>
        <p className={styles.state}>
          <span className="status" data-status={c.status}>
            {c.status}
          </span>
          <span>{stageLine(c, stage, now)}</span>
        </p>
      </header>

      {c.status === 'tripped' ? (
        <ProofCard cover={c} address={address} proof={proof.data} loading={proof.loading} />
      ) : c.status === 'expired' ? (
        <section className={styles.outcome}>
          <h2>Expired</h2>
          <p>
            No signed price proved a touch before {utc(proofDeadline(c), true)}, so the{' '}
            {usdc(c.payout)} USDC escrow was credited back to the maker. That is the cover’s other
            outcome, settled by anyone.
          </p>
        </section>
      ) : (
        <LiveReadout cover={c} spot={spot?.price} now={now} stage={stage} market={market} />
      )}

      {c.status !== 'expired' ? (
        <PriceTrace
          spot={spot}
          trigger={trigger}
          windowStart={c.windowStart}
          windowEnd={c.windowEnd}
          trip={
            c.status === 'tripped'
              ? { price: coverPrice(c, c.tripPrice), time: c.tripPublishTime }
              : undefined
          }
        />
      ) : null}

      {stage === 'open' || stage === 'grace' ? (
        <ProveYourself cover={c} address={address} now={now} onDone={cover.refresh} />
      ) : null}

      <Terms cover={c} address={address} />
      {stage === 'settleable' ? (
        <Settle cover={c} address={address} onDone={cover.refresh} />
      ) : null}
    </div>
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
  stage: ReturnType<typeof phase>;
  market: 'SOL' | 'BTC';
}) {
  const c = props.cover;
  const trigger = coverPrice(c, c.barrier);
  const remaining = Math.max(0, c.windowEnd - Math.max(props.now, c.windowStart));
  const sigma = READOUT_SIGMA[props.market];
  const chance =
    props.spot && remaining > 0
      ? touchProbability(props.spot, trigger, sigma, remaining, c.direction)
      : undefined;
  return (
    <section className={styles.live} aria-label="Live readout">
      <dl className={styles.facts}>
        <div>
          <dt>Spot</dt>
          <dd className="mono">{props.spot ? `$${price(props.spot)}` : '–'}</dd>
        </div>
        <div>
          <dt>To the trigger</dt>
          <dd className="mono">{props.spot ? distance(props.spot, trigger) : '–'}</dd>
        </div>
        <div>
          <dt>Chance of a touch in the rest of the window</dt>
          <dd className="mono">{chance === undefined ? '–' : percent(chance)}</dd>
        </div>
        <div>
          <dt>Escrowed for the buyer</dt>
          <dd className="mono">{usdc(c.payout)} USDC</dd>
        </div>
      </dl>
      <p className="source">
        Chance: model, σ {Math.round(sigma * 100)}%, no drift. The keeper watches every Pyth update
        and proves a touch the moment one prints; anyone else can too.
      </p>
    </section>
  );
}

function ProofCard(props: {
  cover: CoverAccount;
  address: PublicKey;
  proof: Awaited<ReturnType<typeof findProof>> | undefined;
  loading: boolean;
}) {
  const c = props.cover;
  const tripped = coverPrice(c, c.tripPrice);
  const conf = coverPrice(c, c.tripConf);
  return (
    <section className={styles.proof} aria-labelledby="proof-title">
      <h2 id="proof-title">Touched, proven, paid</h2>
      <p className={styles.proofLead}>
        Pyth published {feedName(c.feedId)} at <span className="mono">${price(tripped)}</span>,{' '}
        {c.direction === 'down' ? 'at or below' : 'at or above'} the trigger, inside the window. The
        program checked the signed price and paid {usdc(c.payout)} USDC to the buyer in the same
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
            {utc(c.windowStart, true)} to {utc(c.windowEnd, true)}
          </dd>
        </div>
        <div>
          <dt>Verification</dt>
          <dd>Full (the Pyth router quorum)</dd>
        </div>
        <div>
          <dt>Confidence limit</dt>
          <dd className="mono">{(c.maxConfBps / 100).toFixed(2)}% of price</dd>
        </div>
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
              'not in recent history'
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
    () => readPushFeeds(connection, [c.feedId]).then((m) => m.get(c.feedId) ?? null),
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
      const { value } = await connection.confirmTransaction(
        { signature: sig, blockhash, lastValidBlockHeight },
        'confirmed',
      );
      if (value.err) throw Object.assign(new Error('the proof failed'), { error: value.err });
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
    <section className={styles.prove} aria-labelledby="prove-title">
      <h2 id="prove-title" className={styles.sectionTitle}>
        Prove it yourself
      </h2>
      <p className={styles.proveLead}>
        You don’t need our keeper. Pyth keeps a fully verified {feedName(c.feedId)} price on{' '}
        {COVER_CLUSTER_LABEL}; whenever it trips this cover, anyone can submit it and the program
        pays the buyer.
      </p>
      {tick ? (
        <p aria-live="polite">
          Latest on-chain price:{' '}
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
            ? `Can’t read the push feed on ${COVER_CLUSTER_LABEL}: ${feed.error}`
            : feed.loading
              ? 'Reading the on-chain price…'
              : `Pyth keeps no push feed for this market on ${COVER_CLUSTER_LABEL}.`}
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
        Pyth’s sponsored push feed on {COVER_CLUSTER_LABEL}, read every 3 s: it updates every few
        seconds on mainnet and every few minutes on devnet. From a terminal:{' '}
        <code className="mono">
          node apps/keeper/src/cli.ts prove --cover {address.toBase58()} --push-feed
        </code>
      </p>
    </section>
  );
}

function Terms({ cover: c, address }: { cover: CoverAccount; address: PublicKey }) {
  const rows: Array<[string, string, string?]> = [
    ['Cover', address.toBase58(), explorerUrl('address', address.toBase58())],
    ['Buyer', c.buyer.toBase58(), explorerUrl('address', c.buyer.toBase58())],
    ['Maker', c.maker.toBase58(), explorerUrl('address', c.maker.toBase58())],
    [
      'Trigger',
      `${c.direction === 'down' ? '≤' : '≥'} $${price(coverPrice(c, c.barrier))} (${c.barrier} × 10^${c.expo})`,
    ],
    ['Window', `${utc(c.windowStart, true)} to ${utc(c.windowEnd, true)}`],
    ['Proofs accepted until', utc(proofDeadline(c), true)],
    ['Payout', `${usdc(c.payout, true)} USDC`],
    ['Premium paid', `${usdc(c.premium, true)} USDC`],
    ['Nonce', c.nonce.toString()],
  ];
  return (
    <section aria-labelledby="terms-title">
      <h2 id="terms-title" className={styles.sectionTitle}>
        Terms, as filled
      </h2>
      <table className={styles.terms}>
        <tbody>
          {rows.map(([k, v, href]) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td className="mono">
                {href ? (
                  <a href={href} target="_blank" rel="noreferrer">
                    {v}
                  </a>
                ) : (
                  v
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="source">
        Read from the Cover account on {COVER_CLUSTER_LABEL}. Terms never change after the fill.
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
    <section className={styles.settle}>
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
            const { value } = await connection.confirmTransaction(
              { signature: sig, blockhash, lastValidBlockHeight },
              'confirmed',
            );
            if (value.err)
              throw Object.assign(new Error('settlement failed'), { error: value.err });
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
